// Node's secure random source for the encryption code under test (the app uses expo-crypto).
const { randomBytes } = require("crypto");
const { setRandomSource } = require("./src/link/crypto");
setRandomSource((n) => new Uint8Array(randomBytes(n)));
