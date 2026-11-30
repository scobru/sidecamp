import "@testing-library/jest-dom";

// Full WebCrypto in tests. jsdom's globalThis.crypto is a non-writable getter,
// so redefine it via defineProperty before any module is evaluated.
import { webcrypto } from "node:crypto";
Object.defineProperty(globalThis, "crypto", {
	value: webcrypto,
	writable: true,
	configurable: true,
});
