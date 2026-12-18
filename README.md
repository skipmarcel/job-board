# JobBoard

**A free job tracking app.** Keep every application, resume, contact and follow-up in one place.

JobBoard runs on your own computer and saves everything to a plain folder you can open in Finder. There's no account, no subscription and no cloud, so your job search stays private.

- Track each application's company, role, status, links and the date you applied
- Keep the exact resume and cover letter you sent to each company
- Save a copy of the job description in case the posting comes down, and bold or highlight the parts that matter
- Keep general notes on each application (salary, questions to ask, how it went)
- Log emails, callbacks and interviews, and get reminded when a follow-up is due
- Keep notes on recruiters and other contacts
- Mark rejections with one click and see how many you've had

## Getting started

You need [Node.js](https://nodejs.org) 18 or newer. To check, run `node -v` in Terminal.

```bash
git clone https://github.com/skipmarcel/job-board.git
cd job-board
npm start
```

JobBoard opens at http://localhost:4321 in your browser. There are no packages to install, so you don't need `npm install`.

To start it again later, open Terminal in the folder and run `npm start`. It stops by itself when you close the tab, or press `Ctrl+C` in Terminal.

## How to use

### 1. Add an application

Click **New application**. Fill in the company, role, category, status and the date you applied, plus any links or location you want to keep. Paste the job description so you have a copy, and attach the resume and cover letter you sent, as PDFs. Click **Save application**.

Only the company is required. You can fill in the rest later.

### 2. Keep it up to date

Click an application in the list to open its details. Click any field to edit it. Changes save when you click away or press Enter.

- **Status:** change it with the dropdown at the top, for example from *Applied* to *Interviewing*.
- **Documents:** click **Upload** to add a resume or cover letter, or **Replace** to swap one. The old file is kept.
- **Contacts:** click **+** in *Contacts & recruiters* to save a name, title, email, phone, LinkedIn and notes.
- **Follow-ups:** in *Follow-ups & callbacks*, pick what happened (*Email sent*, *Callback*, *Interview*, *Response* or *Note*), add a date and a short note, then click **Log**.
- **Reminders:** set **Next follow-up** to a date, and the job appears under *Follow-up due* once that day arrives.

### 3. Mark rejections

Click the **✕** on the right of a card to mark that job *Rejected*. The ✕ turns red and the card fades. Made a mistake? Click it again to undo.

### 4. Find what you need

- The sidebar filters the list by **category**, by what **needs attention** (follow-ups due, callbacks, interviews) and by **rejected**. Each shows a count.
- The search box finds applications by company, role, location, source or contact.

### 5. Open or archive an application

- **Show folder** (Mac only) opens that application's folder in Finder, with its PDFs and details.
- The trash icon archives an application. Click it twice to confirm. Nothing is deleted: the folder moves to `_archive` in your data folder.

## Open it from the Dock (Mac)

If you've set up the JobBoard Mac app (`/Applications/JobBoard.app`), it starts JobBoard with one click, so you don't need Terminal. Drag it to the Dock, or find it in Launchpad or Spotlight.

- If JobBoard isn't running, the app starts the server in the background and opens http://localhost:4321. If it's already running, the app just opens the page.
- The server stops by itself about 15 seconds after you close the last JobBoard tab. Reloading the page, or closing one of several JobBoard tabs, doesn't stop it.
- Closing the lid or letting the Mac sleep doesn't stop it, so a tab you left open keeps working when you come back. If JobBoard does stop while a tab is open, the tab shows a red banner and reconnects by itself once you open the JobBoard app again.
- The server's messages go to `~/Library/Logs/JobBoard.log`.
- The app looks for this folder at `~/Desktop/JobBoard`. If you move the folder, change `APP_DIR` in `/Applications/JobBoard.app/Contents/MacOS/JobBoard` to match.

### The icon

The icon files are in `icon/`:

- `icon_1024.png` is the full-size image.
- `JobBoard.icns` is the Mac icon file that the app uses.
- `render.swift` draws the icon.

The browser-tab icon is `public/favicon.png`, a 64px copy of the same icon.

To change the icon, edit `render.swift`, then rebuild it and copy it into the app:

```bash
cd icon
swift render.swift
mkdir -p JobBoard.iconset
for s in 16 32 128 256 512; do
  sips -z $s $s icon_1024.png --out JobBoard.iconset/icon_${s}x${s}.png
  sips -z $((s*2)) $((s*2)) icon_1024.png --out JobBoard.iconset/icon_${s}x${s}@2x.png
done
iconutil -c icns JobBoard.iconset -o JobBoard.icns && rm -r JobBoard.iconset
sips -c 824 824 icon_1024.png --out tile.png && sips -z 64 64 tile.png --out ../public/favicon.png && rm tile.png
cp JobBoard.icns /Applications/JobBoard.app/Contents/Resources/
touch /Applications/JobBoard.app
```

## Where your data goes

By default it goes to `~/Documents/JobBoard Data`:

```
JobBoard Data/
  settings.json                     ← categories and statuses (edit to add your own)
  jobs/
    northwind-studio-senior-graphic-designer-20261202/
      job.json                      ← role, links, description, notes, contacts, follow-ups
      Resume - Jordan-Lee-Resume.pdf
      Cover Letter - Cover-Northwind.pdf
  _archive/                         ← archived applications land here, never erased
```

Each application is a folder you can open in Finder. The **Show folder** button jumps there.
Back it up by putting the data folder in iCloud Drive or Dropbox, and point JobBoard at it:

```bash
JOBBOARD_DATA="~/Library/Mobile Documents/com~apple~CloudDocs/JobBoard Data" npm start
```

## Adding categories or statuses

Stop the app, edit `settings.json` in your data folder, and start it again:

```json
{
  "categories": ["Graphic Design", "Graphic Design Contract", "General Coding", "UX Design"],
  "statuses": ["Applied", "Follow-up due", "Callback", "Interviewing", "Offer", "Rejected"]
}
```

## Tips

- Edits in the detail panel save when you leave a field or press Enter.
- The ✕ on a card marks that job **Rejected**, and the ✕ turns red. Click it again to undo, which puts back the status the job had before.
- Logging a **Callback** moves an "Applied" job to Callback, and logging an **Interview** moves it to Interviewing.
- Set **Next follow-up** to a date and the job appears under *Follow-up due* in the sidebar once that day arrives.
- Replacing a PDF keeps the old file in the folder, so you never lose the version you sent.
- Change the port with `PORT=5000 npm start`.
