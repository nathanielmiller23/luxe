# Rooms, passwords, presence, and typing: tasks

See `design.md`.

- [x] 1 Protocol: `displayName` on join and resume, `typing` frames, `presence`, `authorName`, plus their limits
- [x] 2 Worker: password hashing module (PBKDF2, constant-time compare) with tests
- [x] 3 Worker: `DirectoryDurableObject`, the `/rooms` routes, room config in the room Durable Object, default rooms, rooms must exist
- [x] 4 Worker: private-room token checks, failure rate limit, `expiresAt`
- [x] 5 Worker: presence and typing in the room (session names, broadcast on change, typing throttle)
- [x] 6 Client: directory client, room passes in sessionStorage, access state, password-required flow
- [x] 7 Client: presence and typing state on the room snapshot, `setTyping` with throttle and idle stop, display name
- [x] 8 UI: `CreateRoomForm`, `JoinRoomForm`, `TypingIndicator`, `DisplayNameForm`, participant names in `PresenceSummary`, stories
- [x] 9 App: gateway-mode room list from the directory and remembered private rooms, create and join screens, typing and presence wiring
- [x] 10 Tests: smoke test (room creation, private-room checks, lockout, presence, typing) and browser e2e (create, join private, presence, typing)
- [x] 11 Docs: threat model, real-time status, roadmap, worker README
- [x] 12 Full verification, PR, CI green; merge only on approval
