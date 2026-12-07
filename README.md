# JobBoard

A personal tracker for the jobs you apply to. Everything is saved in a plain folder on your Mac. There's no account, no cloud and nothing to install beyond Node.

## Start it

```bash
cd ~/Desktop/JobBoard
npm start
```

That opens http://localhost:4321 in your browser. It stops when you close the tab, or press `Ctrl+C` in Terminal.
There are no packages to install, so there's no need to run `npm install`. You need Node 18 or newer (`node -v`).

## Open it from the Dock

`/Applications/JobBoard.app` starts JobBoard with one click, so you don't need Terminal. Drag it to the Dock, or find it in Launchpad or Spotlight.

- If JobBoard isn't running, the app starts the server in the background and opens http://localhost:4321. If it's already running, the app just opens the page.
- The server stops by itself about 15 seconds after you close the last JobBoard tab. Reloading the page, or closing one of several JobBoard tabs, doesn't stop it.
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
      job.json                      ← role, links, description, contacts, follow-ups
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
