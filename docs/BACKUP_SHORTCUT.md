# Weekly iCloud backup (iPhone Shortcut)

Once a week a Shortcut downloads **everything** (all tables, the same format as Settings > Export JSON)
and saves it as one file in iCloud Drive. It uses its own **backup key**, which can only read and
can be revoked any time. No password or key is stored in the app or the repo.

## 0. Once: database
Run `supabase/migrations/0006_backup.sql` in the Supabase SQL Editor (paste, Run). It is safe to run twice and deletes nothing.

## 1. Create the key
App > Settings > Backup > **Set up weekly backup**. Keep that screen open: it shows three values once
(Address, apikey, Backup key). Use the copy buttons.

## 2. Build the Shortcut (Shortcuts app > + > name it "Gym Backup")
1. **Get Contents of URL**
   - URL: the *Address* value
   - Tap the arrow: Method **POST**
   - Headers: add `apikey` = the *apikey* value
   - Request Body: **JSON**, add field `p_token` (Text) = the *Backup key*
2. **Format Date**: Current Date, Custom format `yyyy-MM-dd`
3. **Set Name**: set the name of *Contents of URL* to `gym-backup-` + *Formatted Date* + `.json`
4. **Save File**: save *Renamed Item*, turn **Ask Where to Save** off, Destination folder
   `iCloud Drive/Shortcuts/Gym backups` (create the folder first in Files), turn **Overwrite If File Exists** on.
5. (Optional) **Show Notification**: "Gym backup saved".

Run it once by hand. In Files > iCloud Drive > Shortcuts > Gym backups you should see a file of a few MB.
In the app, the backup key now shows "Last backup today".

## 3. Run it every week
Shortcuts > Automation > + > **Time of Day**: Sunday 21:00, Weekly > Run Immediately > select "Gym Backup".

## Restore
Settings > Import accepts these files (same format as Export JSON). Nothing is ever deleted by an import.

## If it fails
- `Unknown or revoked backup key`: the key was revoked or mistyped. Create a new one in Settings.
- `Could not find the function`: 0006 was not run yet.
- An old backup file can be deleted in Files; the database is never touched by the Shortcut.
