// Zero-dependency FIPS 180-4 SHA-256 hasher and length-prefixed domain preimage builder
// used by the OotleGuard smart contract to anchor time-locked withdrawal commitments.

const SHA256_H0: [u32; 8] = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/// Stateful FIPS 180-4 compression context avoiding wide primitive parameter lists.
pub struct Sha256Hasher {
    state: [u32; 8],
}

impl Sha256Hasher {
    /// Initializes the 256-bit SHA state from standard FIPS 180-4 fractional prime constants.
    pub fn new() -> Self {
        Self { state: SHA256_H0 }
    }

    /// Compresses a single 512-bit message block into the internal digest state.
    pub fn compress_block(&mut self, block: &[u8]) {
        let schedule = Self::expand_schedule(block);
        let mut working = Self { state: self.state };
        for (idx, word) in schedule.iter().enumerate() {
            working.step_round(SHA256_K[idx].wrapping_add(*word));
        }
        for (acc, delta) in self.state.iter_mut().zip(working.state.iter()) {
            *acc = acc.wrapping_add(*delta);
        }
    }

    /// Emits the big-endian 32-byte digest from the accumulated compression state.
    pub fn finish(&self) -> [u8; 32] {
        let mut out = [0u8; 32];
        for (idx, word) in self.state.iter().enumerate() {
            out[idx * 4..idx * 4 + 4].copy_from_slice(&word.to_be_bytes());
        }
        out
    }

    fn step_round(&mut self, rk: u32) {
        let s = &mut self.state;
        let s1 = s[4].rotate_right(6) ^ s[4].rotate_right(11) ^ s[4].rotate_right(25);
        let ch = (s[4] & s[5]) ^ ((!s[4]) & s[6]);
        let temp1 = s[7].wrapping_add(s1).wrapping_add(ch).wrapping_add(rk);
        let s0 = s[0].rotate_right(2) ^ s[0].rotate_right(13) ^ s[0].rotate_right(22);
        let maj = (s[0] & s[1]) ^ (s[0] & s[2]) ^ (s[1] & s[2]);
        let temp2 = s0.wrapping_add(maj);

        s[7] = s[6];
        s[6] = s[5];
        s[5] = s[4];
        s[4] = s[3].wrapping_add(temp1);
        s[3] = s[2];
        s[2] = s[1];
        s[1] = s[0];
        s[0] = temp1.wrapping_add(temp2);
    }

    fn expand_schedule(block: &[u8]) -> [u32; 64] {
        let mut w = [0u32; 64];
        for (idx, chunk) in block.chunks_exact(4).take(16).enumerate() {
            w[idx] = u32::from_be_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        w
    }
}

impl Default for Sha256Hasher {
    fn default() -> Self {
        Self::new()
    }
}

/// Computes a raw 32-byte FIPS 180-4 SHA-256 digest over an arbitrary byte slice.
pub fn sha256_digest(bytes: &[u8]) -> [u8; 32] {
    let mut padded = bytes.to_vec();
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    let bit_len = (bytes.len() as u64).wrapping_mul(8);
    padded.extend_from_slice(&bit_len.to_be_bytes());

    let mut hasher = Sha256Hasher::new();
    for block in padded.chunks_exact(64) {
        hasher.compress_block(block);
    }
    hasher.finish()
}

/// Length-prefixed preimage encoder preventing canonical boundary ambiguity across ticket fields.
pub struct LengthPrefixedBuffer {
    bytes: Vec<u8>,
}

impl LengthPrefixedBuffer {
    /// Allocates an empty preimage buffer with capacity suited for commitment payloads.
    pub fn new() -> Self {
        Self {
            bytes: Vec::with_capacity(128),
        }
    }

    /// Appends a 32-bit little-endian byte count followed by the field bytes.
    pub fn append_field(&mut self, field: &[u8]) {
        self.bytes.extend_from_slice(&(field.len() as u32).to_le_bytes());
        self.bytes.extend_from_slice(field);
    }

    /// Returns the lowercase hexadecimal FIPS 180-4 digest of the accumulated preimage.
    pub fn into_hex_digest(self) -> String {
        format_hex_digest(&sha256_digest(&self.bytes))
    }
}

/// Formats a 32-byte digest into lowercase canonical hexadecimal notation.
pub fn format_hex_digest(digest: &[u8; 32]) -> String {
    let mut out = String::with_capacity(64);
    for byte in digest {
        out.push_str(&format!("{:02x}", byte));
    }
    out
}

impl Default for LengthPrefixedBuffer {
    fn default() -> Self {
        Self::new()
    }
}
