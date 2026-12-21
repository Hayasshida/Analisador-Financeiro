# Application-level local auth without SQLCipher encryption

We will authenticate users locally inside the app using PBKDF2-SHA256 with a per-user salt stored in a standard unencrypted SQLite database in the OS app-data directory, rather than encrypting the entire database file with SQLCipher. This keeps the Tauri build simple (standard `@tauri-apps/plugin-sql` without native SQLCipher/OpenSSL cross-compilation) while providing per-user login and data isolation on a personal machine.

## Considered Options

- **SQLCipher (full database encryption)**: protects against direct filesystem inspection of the `.db` file, but adds native C/OpenSSL build complexity across Windows/Linux/macOS and complicates multi-user login before decrypting the user table.

## Consequences

- Login protects access through the UI, not against someone with direct access to the user's OS filesystem opening the SQLite file.
- Passwords are never stored in plaintext, and migrating to SQLCipher later would require a dedicated database migration step.
