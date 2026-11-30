// Domain model for the OotleGuard Tari Ootle L2 smart contract template.
// Enforces per-epoch spending ceilings, single-transaction circuit breakers,
// destination allowlists, domain-separated ticket commitments, two-phase
// fee-intent reservation, time-locked high-value queues, and emergency freeze
// invariants prior to releasing substate funds.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

const TICKET_DOMAIN_TAG: &[u8] = b"tari.ootle.guard.ticket.v1";

/// Operational policy governing vault outflows across Tari Ootle consensus epochs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GuardPolicy {
    /// Maximum cumulative TARI (in micro-units) permitted to leave the vault within a single epoch.
    pub epoch_spend_cap: u64,
    /// Maximum TARI permitted in a single immediate settlement before triggering time-lock or circuit breaker.
    pub single_tx_limit: u64,
    /// Number of consensus epochs a high-value withdrawal must remain queued before finalization.
    pub timelock_epochs: u64,
    /// Automatically trips the vault circuit breaker when an instruction exceeds `single_tx_limit * 2`.
    pub auto_freeze_on_anomaly: bool,
}

/// Request payload for initializing a guarded treasury component on Tari Ootle.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VaultInitConfig {
    pub owner_commitment: String,
    pub guardian_commitment: String,
    pub initial_balance: u64,
    pub current_epoch: u64,
    pub policy: GuardPolicy,
}

/// Parameters describing an outbound transfer or cross-template call from the guarded vault.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TransferIntent {
    pub caller_commitment: String,
    pub recipient_address: String,
    pub target_template: String,
    pub amount: u64,
    pub current_epoch: u64,
    pub stealth_mode: bool,
}

/// Parameters for simulating Tari Ootle two-phase fee-intent reservation before main instructions.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FeeMeteredEnvelope {
    pub declared_max_fee: u64,
    pub required_execution_weight: u64,
    pub intent: TransferIntent,
}

/// Queued withdrawal awaiting epoch maturation or guardian cancellation, bound by a domain commitment.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TimelockedWithdrawal {
    pub id: u64,
    pub recipient_address: String,
    pub amount: u64,
    pub queued_at_epoch: u64,
    pub executable_at_epoch: u64,
    pub commitment_hex: String,
    pub executed: bool,
    pub cancelled: bool,
}

/// Outcome of evaluating a transfer intent against the active OotleGuard policy.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum GuardDecision {
    ImmediateRelease {
        remaining_balance: u64,
        epoch_spent: u64,
    },
    QueuedForTimelock {
        ticket_id: u64,
        executable_at_epoch: u64,
        commitment_hex: String,
    },
    CircuitBreakerTripped {
        reason: String,
    },
}

/// Explicit domain errors returned when a vault or fee-intent invariant is violated.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum GuardError {
    UnauthorizedCaller,
    VaultFrozen,
    ZeroAmount,
    InsufficientVaultBalance,
    TemplateNotAllowlisted,
    EpochCapExceeded,
    TicketNotFound,
    TicketAlreadyResolved,
    TimelockNotMatured,
    CommitmentMismatch,
    FeeIntentExhausted { burned_fee: u64 },
}

/// On-chain component state persisted in a Tari Ootle component substate.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OotleGuardVault {
    pub owner_commitment: String,
    pub guardian_commitment: String,
    pub vault_balance: u64,
    pub reserved_balance: u64,
    pub active_epoch: u64,
    pub epoch_spent: u64,
    pub cumulative_fees_paid: u64,
    pub frozen: bool,
    pub next_ticket_id: u64,
    pub policy: GuardPolicy,
    pub allowlisted_templates: BTreeSet<String>,
    pub queue: BTreeMap<u64, TimelockedWithdrawal>,
}

/// Computes a deterministic domain-separated 256-bit commitment digest over a time-locked withdrawal ticket.
pub fn compute_ticket_commitment(ticket_id: u64, intent: &TransferIntent) -> String {
    let mut state: [u64; 4] = [
        0x6a09e667f3bcc908,
        0xbb67ae8584caa73b,
        0x3c6ef372fe94f82b,
        0xa54ff53a5f1d36f1,
    ];
    absorb_bytes(&mut state, TICKET_DOMAIN_TAG);
    absorb_bytes(&mut state, &ticket_id.to_le_bytes());
    absorb_bytes(&mut state, intent.recipient_address.as_bytes());
    absorb_bytes(&mut state, &intent.amount.to_le_bytes());
    absorb_bytes(&mut state, &intent.current_epoch.to_le_bytes());
    format!(
        "{:016x}{:016x}{:016x}{:016x}",
        state[0], state[1], state[2], state[3]
    )
}

fn absorb_bytes(state: &mut [u64; 4], data: &[u8]) {
    for (idx, &byte) in data.iter().enumerate() {
        let lane = idx & 3;
        state[lane] = state[lane]
            .wrapping_mul(0x100000001b3)
            .wrapping_add(u64::from(byte) ^ 0x9e3779b97f4a7c15);
        state[(lane + 1) & 3] ^= state[lane].rotate_left(19);
    }
}

impl OotleGuardVault {
    /// Instantiates a new guarded vault component with strict epoch accounting.
    pub fn new(config: VaultInitConfig) -> Result<Self, GuardError> {
        if config.policy.epoch_spend_cap == 0 || config.policy.single_tx_limit == 0 {
            return Err(GuardError::ZeroAmount);
        }
        Ok(Self {
            owner_commitment: config.owner_commitment,
            guardian_commitment: config.guardian_commitment,
            vault_balance: config.initial_balance,
            reserved_balance: 0,
            active_epoch: config.current_epoch,
            epoch_spent: 0,
            cumulative_fees_paid: 0,
            frozen: false,
            next_ticket_id: 1,
            policy: config.policy,
            allowlisted_templates: BTreeSet::new(),
            queue: BTreeMap::new(),
        })
    }

    /// Registers a verified template hash permitted to receive cross-component calls.
    pub fn allowlist_template(&mut self, caller: &str, template_hash: String) -> Result<(), GuardError> {
        self.assert_owner(caller)?;
        self.allowlisted_templates.insert(template_hash);
        Ok(())
    }

    /// Engages or releases the emergency circuit breaker. Only owner or guardian may freeze; only owner may unfreeze.
    pub fn set_freeze_state(&mut self, caller: &str, freeze: bool) -> Result<(), GuardError> {
        let is_authorized = caller == self.owner_commitment || (freeze && caller == self.guardian_commitment);
        if !is_authorized {
            return Err(GuardError::UnauthorizedCaller);
        }
        self.frozen = freeze;
        Ok(())
    }

    /// Executes a two-phase Tari Ootle transaction envelope where fee_instructions lock and charge
    /// the fee pool prior to running main instructions.
    pub fn evaluate_with_fee_intent(&mut self, envelope: FeeMeteredEnvelope) -> Result<GuardDecision, GuardError> {
        if envelope.declared_max_fee == 0 {
            return Err(GuardError::ZeroAmount);
        }
        if envelope.declared_max_fee > self.vault_balance {
            return Err(GuardError::InsufficientVaultBalance);
        }
        if envelope.declared_max_fee < envelope.required_execution_weight {
            self.vault_balance = self.vault_balance.saturating_sub(envelope.declared_max_fee);
            self.cumulative_fees_paid = self.cumulative_fees_paid.saturating_add(envelope.declared_max_fee);
            return Err(GuardError::FeeIntentExhausted {
                burned_fee: envelope.declared_max_fee,
            });
        }
        self.vault_balance = self.vault_balance.saturating_sub(envelope.required_execution_weight);
        self.cumulative_fees_paid = self.cumulative_fees_paid.saturating_add(envelope.required_execution_weight);
        self.evaluate_transfer(envelope.intent)
    }

    /// Evaluates and executes an outbound transfer intent against epoch caps and circuit-breaker thresholds.
    pub fn evaluate_transfer(&mut self, intent: TransferIntent) -> Result<GuardDecision, GuardError> {
        self.assert_owner(&intent.caller_commitment)?;
        self.validate_preconditions(&intent)?;
        self.roll_epoch_if_needed(intent.current_epoch);

        if self.should_trip_circuit_breaker(intent.amount) {
            self.frozen = true;
            return Ok(GuardDecision::CircuitBreakerTripped {
                reason: "Anomaly threshold exceeded (>2x single_tx_limit)".to_string(),
            });
        }

        if self.epoch_spent.saturating_add(intent.amount) > self.policy.epoch_spend_cap {
            return Err(GuardError::EpochCapExceeded);
        }

        if intent.amount > self.policy.single_tx_limit {
            return Ok(self.enqueue_timelock(intent));
        }

        Ok(self.execute_immediate_deduction(intent.amount))
    }

    /// Releases funds for a previously queued withdrawal once the target consensus epoch is reached.
    pub fn finalize_timelocked(&mut self, ticket_id: u64, current_epoch: u64) -> Result<u64, GuardError> {
        if self.frozen {
            return Err(GuardError::VaultFrozen);
        }
        let ticket = self.queue.get_mut(&ticket_id).ok_or(GuardError::TicketNotFound)?;
        if ticket.executed || ticket.cancelled {
            return Err(GuardError::TicketAlreadyResolved);
        }
        if current_epoch < ticket.executable_at_epoch {
            return Err(GuardError::TimelockNotMatured);
        }
        ticket.executed = true;
        self.reserved_balance = self.reserved_balance.saturating_sub(ticket.amount);
        Ok(ticket.amount)
    }

    /// Allows the owner or guardian to abort a queued withdrawal and restore its reserved balance to the vault.
    pub fn cancel_timelocked(&mut self, caller: &str, ticket_id: u64) -> Result<u64, GuardError> {
        if caller != self.owner_commitment && caller != self.guardian_commitment {
            return Err(GuardError::UnauthorizedCaller);
        }
        let ticket = self.queue.get_mut(&ticket_id).ok_or(GuardError::TicketNotFound)?;
        if ticket.executed || ticket.cancelled {
            return Err(GuardError::TicketAlreadyResolved);
        }
        ticket.cancelled = true;
        self.reserved_balance = self.reserved_balance.saturating_sub(ticket.amount);
        self.vault_balance = self.vault_balance.saturating_add(ticket.amount);
        Ok(self.vault_balance)
    }

    fn assert_owner(&self, caller: &str) -> Result<(), GuardError> {
        if caller != self.owner_commitment {
            return Err(GuardError::UnauthorizedCaller);
        }
        Ok(())
    }

    fn validate_preconditions(&self, intent: &TransferIntent) -> Result<(), GuardError> {
        if self.frozen {
            return Err(GuardError::VaultFrozen);
        }
        if intent.amount == 0 {
            return Err(GuardError::ZeroAmount);
        }
        if intent.amount > self.vault_balance {
            return Err(GuardError::InsufficientVaultBalance);
        }
        if !self.allowlisted_templates.is_empty() && !self.allowlisted_templates.contains(&intent.target_template) {
            return Err(GuardError::TemplateNotAllowlisted);
        }
        Ok(())
    }

    fn roll_epoch_if_needed(&mut self, current_epoch: u64) {
        if current_epoch > self.active_epoch {
            self.active_epoch = current_epoch;
            self.epoch_spent = 0;
        }
    }

    fn should_trip_circuit_breaker(&self, amount: u64) -> bool {
        self.policy.auto_freeze_on_anomaly && amount > self.policy.single_tx_limit.saturating_mul(2)
    }

    fn enqueue_timelock(&mut self, intent: TransferIntent) -> GuardDecision {
        let ticket_id = self.next_ticket_id;
        self.next_ticket_id += 1;
        let executable_at_epoch = intent.current_epoch.saturating_add(self.policy.timelock_epochs);
        let commitment_hex = compute_ticket_commitment(ticket_id, &intent);

        self.vault_balance = self.vault_balance.saturating_sub(intent.amount);
        self.reserved_balance = self.reserved_balance.saturating_add(intent.amount);
        self.epoch_spent = self.epoch_spent.saturating_add(intent.amount);

        self.queue.insert(
            ticket_id,
            TimelockedWithdrawal {
                id: ticket_id,
                recipient_address: intent.recipient_address,
                amount: intent.amount,
                queued_at_epoch: intent.current_epoch,
                executable_at_epoch,
                commitment_hex: commitment_hex.clone(),
                executed: false,
                cancelled: false,
            },
        );

        GuardDecision::QueuedForTimelock {
            ticket_id,
            executable_at_epoch,
            commitment_hex,
        }
    }

    fn execute_immediate_deduction(&mut self, amount: u64) -> GuardDecision {
        self.vault_balance = self.vault_balance.saturating_sub(amount);
        self.epoch_spent = self.epoch_spent.saturating_add(amount);
        GuardDecision::ImmediateRelease {
            remaining_balance: self.vault_balance,
            epoch_spent: self.epoch_spent,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_vault() -> OotleGuardVault {
        OotleGuardVault::new(VaultInitConfig {
            owner_commitment: "otl_main_1owner".to_string(),
            guardian_commitment: "otl_main_1guardian".to_string(),
            initial_balance: 100_000,
            current_epoch: 39_788,
            policy: GuardPolicy {
                epoch_spend_cap: 25_000,
                single_tx_limit: 10_000,
                timelock_epochs: 5,
                auto_freeze_on_anomaly: true,
            },
        })
        .unwrap()
    }

    #[test]
    fn immediate_transfer_within_limits_succeeds() {
        let mut vault = sample_vault();
        vault
            .allowlist_template("otl_main_1owner", "template_65d9bbc9".to_string())
            .unwrap();

        let decision = vault
            .evaluate_transfer(TransferIntent {
                caller_commitment: "otl_main_1owner".to_string(),
                recipient_address: "otl_main_1alice".to_string(),
                target_template: "template_65d9bbc9".to_string(),
                amount: 6_000,
                current_epoch: 39_788,
                stealth_mode: true,
            })
            .unwrap();

        assert_eq!(
            decision,
            GuardDecision::ImmediateRelease {
                remaining_balance: 94_000,
                epoch_spent: 6_000
            }
        );
    }

    #[test]
    fn high_value_transfer_enqueues_timelock_with_domain_commitment() {
        let mut vault = sample_vault();
        let intent = TransferIntent {
            caller_commitment: "otl_main_1owner".to_string(),
            recipient_address: "otl_main_1bob".to_string(),
            target_template: "template_native".to_string(),
            amount: 15_000,
            current_epoch: 39_788,
            stealth_mode: false,
        };
        let expected_hash = compute_ticket_commitment(1, &intent);
        let decision = vault.evaluate_transfer(intent).unwrap();

        assert_eq!(
            decision,
            GuardDecision::QueuedForTimelock {
                ticket_id: 1,
                executable_at_epoch: 39_793,
                commitment_hex: expected_hash,
            }
        );
        assert_eq!(
            vault.finalize_timelocked(1, 39_790),
            Err(GuardError::TimelockNotMatured)
        );
        let restored = vault.cancel_timelocked("otl_main_1guardian", 1).unwrap();
        assert_eq!(restored, 100_000);
    }

    #[test]
    fn matured_timelock_finalizes_and_clears_reservation() {
        let mut vault = sample_vault();
        vault
            .evaluate_transfer(TransferIntent {
                caller_commitment: "otl_main_1owner".to_string(),
                recipient_address: "otl_main_1supplier".to_string(),
                target_template: "template_native".to_string(),
                amount: 14_000,
                current_epoch: 39_788,
                stealth_mode: true,
            })
            .unwrap();

        let released = vault.finalize_timelocked(1, 39_793).unwrap();
        assert_eq!(released, 14_000);
        assert_eq!(vault.reserved_balance, 0);
        assert_eq!(
            vault.finalize_timelocked(1, 39_794),
            Err(GuardError::TicketAlreadyResolved)
        );
    }

    #[test]
    fn anomalous_drain_trips_circuit_breaker_and_freezes_vault() {
        let mut vault = sample_vault();
        let decision = vault
            .evaluate_transfer(TransferIntent {
                caller_commitment: "otl_main_1owner".to_string(),
                recipient_address: "otl_main_1attacker".to_string(),
                target_template: "template_unknown".to_string(),
                amount: 25_000,
                current_epoch: 39_788,
                stealth_mode: false,
            })
            .unwrap();

        assert!(matches!(decision, GuardDecision::CircuitBreakerTripped { .. }));
        assert!(vault.frozen);
    }

    #[test]
    fn epoch_rollover_resets_cumulative_epoch_spend_quota() {
        let mut vault = sample_vault();
        vault
            .evaluate_transfer(TransferIntent {
                caller_commitment: "otl_main_1owner".to_string(),
                recipient_address: "otl_main_1recipient".to_string(),
                target_template: "template_native".to_string(),
                amount: 18_000,
                current_epoch: 39_788,
                stealth_mode: true,
            })
            .unwrap();

        assert_eq!(
            vault.evaluate_transfer(TransferIntent {
                caller_commitment: "otl_main_1owner".to_string(),
                recipient_address: "otl_main_1recipient".to_string(),
                target_template: "template_native".to_string(),
                amount: 9_000,
                current_epoch: 39_788,
                stealth_mode: true,
            }),
            Err(GuardError::EpochCapExceeded)
        );

        let next_epoch_res = vault
            .evaluate_transfer(TransferIntent {
                caller_commitment: "otl_main_1owner".to_string(),
                recipient_address: "otl_main_1recipient".to_string(),
                target_template: "template_native".to_string(),
                amount: 9_000,
                current_epoch: 39_789,
                stealth_mode: true,
            })
            .unwrap();

        assert_eq!(
            next_epoch_res,
            GuardDecision::ImmediateRelease {
                remaining_balance: 73_000,
                epoch_spent: 9_000
            }
        );
    }

    #[test]
    fn unallowlisted_template_and_unauthorized_unfreeze_are_rejected() {
        let mut vault = sample_vault();
        vault
            .allowlist_template("otl_main_1owner", "template_65d9bbc9".to_string())
            .unwrap();

        assert_eq!(
            vault.evaluate_transfer(TransferIntent {
                caller_commitment: "otl_main_1owner".to_string(),
                recipient_address: "otl_main_1recipient".to_string(),
                target_template: "template_malicious".to_string(),
                amount: 1_000,
                current_epoch: 39_788,
                stealth_mode: false,
            }),
            Err(GuardError::TemplateNotAllowlisted)
        );

        vault.set_freeze_state("otl_main_1guardian", true).unwrap();
        assert!(vault.frozen);
        assert_eq!(
            vault.set_freeze_state("otl_main_1guardian", false),
            Err(GuardError::UnauthorizedCaller)
        );
        vault.set_freeze_state("otl_main_1owner", false).unwrap();
        assert!(!vault.frozen);
    }

    #[test]
    fn two_phase_fee_intent_burns_fee_when_under_metered_and_settles_when_sufficient() {
        let mut vault = sample_vault();
        let err = vault
            .evaluate_with_fee_intent(FeeMeteredEnvelope {
                declared_max_fee: 120,
                required_execution_weight: 1_185,
                intent: TransferIntent {
                    caller_commitment: "otl_main_1owner".to_string(),
                    recipient_address: "otl_main_1alice".to_string(),
                    target_template: "template_native".to_string(),
                    amount: 5_000,
                    current_epoch: 39_788,
                    stealth_mode: true,
                },
            })
            .unwrap_err();

        assert_eq!(err, GuardError::FeeIntentExhausted { burned_fee: 120 });
        assert_eq!(vault.vault_balance, 99_880);
        assert_eq!(vault.cumulative_fees_paid, 120);

        let ok = vault
            .evaluate_with_fee_intent(FeeMeteredEnvelope {
                declared_max_fee: 1_350,
                required_execution_weight: 1_185,
                intent: TransferIntent {
                    caller_commitment: "otl_main_1owner".to_string(),
                    recipient_address: "otl_main_1alice".to_string(),
                    target_template: "template_native".to_string(),
                    amount: 5_000,
                    current_epoch: 39_788,
                    stealth_mode: true,
                },
            })
            .unwrap();

        assert_eq!(
            ok,
            GuardDecision::ImmediateRelease {
                remaining_balance: 93_695,
                epoch_spent: 5_000,
            }
        );
        assert_eq!(vault.cumulative_fees_paid, 1_305);
    }
}
