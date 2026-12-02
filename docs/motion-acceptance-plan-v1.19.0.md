# Throw redesign acceptance — v1.19.0

Scope: the throwing mechanism. Preserve the stable layout, shared tracking, grip protections, pickup, catching and partner retrieval.

## Functional criteria

1. An ordinary right thumb–index pinch can pick up, move and release a powered throw, with the middle finger open throughout.
2. Middle finger state, palm rotation and the old load profile cannot gate or amplify the new throw.
3. A stationary release drops the ball with no finger-opening displacement at launch.
4. Gentle, normal and fast movements on the same heading produce increasing strength and the same launch angle; normal motion can reach Orbit, while a weak throw can land short.
5. Signed horizontal movement changes left/right heading. Upward movement has more loft than downward movement. The ball is not steered to a guaranteed target.
6. First opening freezes the last closed pointer, recent movement and actual onset timestamp. Later confirmation and finger spreading cannot change them.
7. A surprise 400 ms delay after fast source captures expires old power. Supported slow serial capture cadences retain bounded two-sample evidence.
8. Reversal follows the latest coherent stroke. Observed rest returns to zero. Wrist/body noise cannot move the energy meter when the shared pointer is still.
9. Projected-palm collapse cannot open maintained contact. Missing, contradictory or stale contact cannot launch a ball; recovery starts without old power.
10. Ownership/session loss, Stop, Pause and Reset cannot reuse old throw evidence.
11. The existing meter reports recent throw strength and expires on its real capture/delivery clocks; rendering cannot authorize movement.
12. A real host pipeline with scripted detector input completes pickup→throw→partner return→new pinch catch.
13. The UI stylesheet, render scene and shared hand-tracking logic retain their previous content; only throw labels/instructions and current release asset references are updated as necessary.
14. The installation includes the current natural throw module and versioned graph; extraction and actual public download are checked.

## Device evidence

Physical camera acceptance remains Pending until tested by a person on the intended camera. Record successful/failed attempts, camera cadence, lighting and distance. A passing synthetic trace verifies the control path, not the user's experience.
