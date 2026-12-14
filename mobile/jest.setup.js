// Node's secure random source for the encryption code under test (the app uses expo-crypto).
const { randomBytes } = require("crypto");
const { useRandomSource } = require("./src/link/crypto");
useRandomSource((n) => new Uint8Array(randomBytes(n)));
