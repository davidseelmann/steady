# Steady — Personal All-in-One Wellness PWA

A calm, offline-first Progressive Web App designed for effortless phone logging of **home bodyweight exercises**, **watch-free unstructured runs**, **stretching**, **meditation**, and **mood check-ins** — complete with forgiving Streak Freeze shields and habit–mood correlations.

---

## Upload to Any Spare GitHub Repo (Zero Tinkering)

Everything uses relative asset paths (`base: './'`) so it deploys cleanly under **any** repository name on GitHub Pages without editing a single config file.

1. **Unzip** `steady-wellness-github-ready.zip`.
2. Open any spare GitHub repository on github.com → click **Add file → Upload files** → drag all files & folders from inside the unzipped folder (including `.github/`) → click **Commit changes**.
   - *(Or via terminal: `git init && git add . && git commit -m "init" && git branch -M main && git remote add origin <your-repo-url> && git push -u origin main`)*
3. Open the **Actions** tab on GitHub — **Deploy Steady PWA to GitHub Pages** runs automatically (~45s) and publishes your live link at:
   `https://<your-username>.github.io/<your-repo-name>/`
   *(If Pages isn't enabled yet on your repo, open **Settings → Pages** and set Source to **GitHub Actions**.)*
4. Open that URL on your phone:
   - **iPhone (Safari)**: Tap **Share → Add to Home Screen**
   - **Android (Chrome)**: Tap **Menu → Install App**

All workout logs, streaks, and mood check-ins stay **100% private on your phone** (`IndexedDB` + `localStorage` mirror + 1-tap JSON export/restore).

---

## Local Development Commands

```bash
npm install      # Install dependencies
npm run dev      # Start local dev server
npm test         # Run Vitest unit tests
npm run lint     # Run oxlint checks
npm run build    # Typecheck & build offline PWA bundle into dist/
```
