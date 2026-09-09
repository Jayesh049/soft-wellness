/**
 * Re-export shim: the implementation lives in src/ so that the server build
 * (rootDir: src) can import it without reaching outside rootDir.
 */
export { contactsFor } from "../src/care/hospitalContacts.js";
