# Cairn

Mark the trail. Split the bill. A group-trip expense app where the trip is a zoomable map.

- **Route** (zoomed out): each stop is an island; size and contour show spend.
- **Place** (zoom in): every expense is a coin. Fill = who paid, outer ring = who shares it.
- **Receipt** (click a coin): split breakdown plus a comment thread for that expense.
- **Dock**: tap a person to spotlight what they paid and owe.
- **Drop a coin**: calculator keypad (`120÷4`), 17 currencies, equal / shares / exact splits.
- **The Campfire**: group chat with `/paid 84 dinner with ana`, `/calc`, `/next`, `/balance`, `/settle`.
- **The Reckoning**: minimal payments to settle everything (e.g. 45 → 3).
- **Sync by link**: no server. Copy a link, send it to the group, opening it merges everyone's coins and chat.

## Run
```bash
python3 serve.py 5273   # or: npm start   → http://localhost:5273
npm test                # money/split/merge tests
```
No build step. Installable as a PWA (Add to Home Screen). Data lives in localStorage.

Shortcuts: `n` add, `c` chat, `+`/`-` zoom, `0` fit, `Esc` back out.
