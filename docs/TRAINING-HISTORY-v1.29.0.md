# Saved training sessions and movement progress

Extract the full v1.29.0 ZIP over `/pinch/` and sign in. Existing installations add the training history tables to the private account database on the first account request. New installations can create the first administrator with `/pinch/install.php`. PHP 8.1 or later with PDO SQLite is required.

Open **Recognizer** in Hand Training or **Test** in Motion Capture, then expand **Training history**. Start named-movement practice with the existing camera and countdown controls. Finishing a guided routine or choosing **End practice** saves the summary to your account, including the date, practice duration, pauses, detected movements, and every guided step's target and counted reps. The duration measures active practice time. History shows the most recently saved sessions first.

The **Movement progress** section groups the totals by exact movement name and hand channel in the relevant editor. A recognized movement can appear in the detection total even when the routine expected another movement. Guided rep totals show how many reps counted toward the targets. Use the existing validation tools to measure recognition accuracy with controlled fresh attempts.

**Use suggested routine** fills up to three moves with short, editable rep targets based on a recent saved session and the camera movements taught in the current editor. An unfinished step gets priority when there are taught movements from it. Start the routine through the regular camera and countdown controls.

Training history follows your sign-in to another device. Recordings, landmarks, recognizer data, and teaching examples stay in the editor's local browser storage. Account, trainer, and venue roles grant access to their own personal history through the signed-in account. Guests can export a practice summary from the editor.

After a connection problem, the editor displays **Save pending**. Choose **Retry saving**, reconnect, or reopen the same editor under the same account. Browser storage keeps the pending summary until the server confirms it. If browser storage is disabled, keep that page open to retry. A canceled countdown, interrupted in-progress movement, or closing the editor mid-practice cannot create a finished routine.
