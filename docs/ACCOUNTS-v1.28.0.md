# Accounts and venue workspaces · v1.28.0

## Install on your hosting account

1. Extract the complete deployment ZIP over your existing `/pinch/` folder. PHP **8.1 or later** and **PDO SQLite** are required. Keep HTTPS enabled.
2. Open **`https://your-site.example/pinch/install.php`**. The installer shows the location of a private `setup-code.txt` file above `public_html`.
3. In **cPanel → File Manager**, go above `public_html`, open that file and copy the code. Paste it into the installer, then enter your name, admin email, password, installation URL and an account email sender permitted by your host.
4. Choose **Create admin account**. The installer signs you in, removes the private code file and locks itself after the first administrator exists. You can remove `install.php` afterward; future ZIP updates do not reopen it.

The setup code is generated on your own server. It is never included in a public release or shown to website visitors. No terminal command or database creation is needed. First-time setup creates a SQLite database and a private PHP configuration above the public document root. A writable parent of `public_html` is required. If the installer reports missing PDO SQLite, enable `pdo_sqlite` in the hosting PHP extensions panel.

The installation URL should include your application folder, for example `https://vp3.me/pinch`. A site at the domain root uses `https://your-site.example`. Normal public account installations require HTTPS; HTTP is allowed only for loopback development.

For advanced installations, `VISION_LAB_ACCOUNTS_CONFIG` can name an existing private PHP file returning `base_url`, `state_dir`, `setup_key` and `mail_from`. `api/accounts-cli.php init URL DOCUMENT_ROOT` remains available for hosts with terminal access. A setup key must have at least 24 characters. Configuration, database files, setup codes and backups belong outside the public website folder.

## Account roles

Every account has customer access. A person can enable trainer tools in My account. Trainer tools describe application permissions; they do not assert a professional qualification. Administrator access is assigned by an existing administrator after email verification and current-password confirmation. The last active administrator cannot be removed or suspended.

Registration sends a verification email. Unverified accounts can use their own local editors, edit their profile and recover their password. Email verification is required before creating a venue, accepting a targeted invitation or connecting with another person. Password recovery uses a single-use 30-minute link. Verification links expire in 24 hours. Both links place tokens in URL fragments; the account screen removes the fragment before making a request. A new verification or recovery request invalidates the older link of that kind.

Passwords use PHP password hashing and verification. Authentication rotates opaque HttpOnly, SameSite=Lax cookies, with Secure on HTTPS and a path scoped to this installation. Idle sessions expire after 30 minutes and absolute sessions after 12 hours. Password changes and resets invalidate other sessions. Suspending an account revokes its sessions immediately. The browser checks its identity when refocused and periodically while visible; an account change closes camera/worker activity and asks for a reload.

The configured sender must be accepted by your host. Browser tests capture real PHP `mail()` output using a local test mail transport. Delivery to real inboxes, spam filtering and domain sender configuration require a hosting test. The application reports failed verification email requests and supports resend.

## Venue workspaces

A venue has one owner, managers, trainers and members. One account can belong to multiple venues. Venue roles are independent of a person's global customer/trainer roles.

| Venue role | Access |
| --- | --- |
| Owner | Edit venue; invite members, trainers and managers; manage roles; transfer ownership |
| Manager | Edit venue; invite and manage trainers and members |
| Trainer / member | Read the venue roster; leave the venue |

Owners and managers can see member email addresses to administer membership. Other members receive names and venue roles. Venue rosters and invitations are checked against the current signed-in membership on every server request. Platform administrators manage accounts and access history; venue membership is still required to open a venue's workspace.

Choose **Create invitation link** and share the link with the named person. Invitations are bound to a verified email address, expire in 7 days, can be revoked, and can be accepted once. A fresh invitation replaces an unused invitation from the same sender to the same recipient in that workspace. Acceptance also rechecks the sender's current authority. Joining never upgrades an existing member's role. Use Save role for that change.

The owner must transfer ownership to another active member before leaving. Transfer requires the owner's current password and makes the old owner a manager. A venue owner account must transfer its venues before an administrator can suspend it.

## Trainer connections and training privacy

Trainers can create customer invitation links. Acceptance records the relationship; either person can disconnect. A venue invitation and a trainer connection are separate choices. Disabling trainer tools removes that account's trainer connections and outstanding trainer invitations.

This release establishes account and membership records. It does not upload training examples, recordings, profiles or live-session results. Shared progress, routine assignments and server session history are subsequent work. Administrators and venue staff receive no automatic access to local training evidence.

The editor header shows the signed-in account name. Signed-in accounts use their own browser IndexedDB and local-summary names. Guest mode preserves the existing guest names and examples. Signing in does not automatically claim or import guest teaching. To move your own data, export a guest profile, sign in and import it. Changing devices still requires export/import. This browser storage separation prevents accidental account mixing in the application; people sharing one operating-system/browser profile should treat that device's local storage as shared device data.

Action mappings #4 remain on hold. The hand/body editor layouts, countdowns, three-finger pickup and assisted toss are retained.

## Verification scope

Acceptance covers the real PHP service and SQLite database, first-run form, cookies, CSRF, role and venue boundaries, invitation replay and expiry, ownership continuity, revocation, password reset, account UI and local profile separation. Desktop/mobile Chromium and WebKit exercise the newly extracted ZIP. Physical webcam recognition and actual hosting/email delivery remain separate installation checks.
