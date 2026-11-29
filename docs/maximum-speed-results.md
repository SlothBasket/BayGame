# Continuous maximum speed — November 29, 2026

Fish Lab: **Max speed** continuously processes available ecological work without accumulating a wall-clock speed target. Pause stops it; Max speed resumes; a numbered speed returns to normal pacing. Actual speed and simulated days are shown. Existing real-time debt is retained, not discarded. Native event ordering, animal detail levels and behavior remain unchanged. Worker sleeps are avoided while work remains, and deadline checks are amortized over eight events.

Godot 4.5.2, seed 18472, full bay starting with 44,694 records: 8,000 game fish, 34,973 bait records representing about two million prey units, 80 predators and 1,641 bottom resources. Existing distance detail is enabled. Rendered dense-view samples last 20 seconds each, not days of simulated activity.

- Fixed 60×: achieved 59.94×, 60.04 FPS, ending debt change zero. Maximum observed queue 0.587 simulated seconds (9.8 ms at 60×).
- Fixed 80×: debt grew 5.02 simulated seconds; not exposed as a fixed speed.
- Continuous Max with new fish graphics: achieved 75.65×, 60.03 FPS, p95 frame 16.75 ms, worst 16.92 ms, zero observed backlog and zero prey conservation error. Fish Lab drawing p95 2.28 ms per frame versus 5.45 ms in the previous marker run (different ecological moments).

New shared SVG markers cover all eight game-fish species, eight forage types and four predators; fixed-size school clusters represent aggregate pods. No additional simulation records or animal nodes. Overview remains inexpensive dots. Numeric length scaling is shared between species. Rebuild artwork with `python tools/art/fish_markers.py`.

Native build and existing core checks passed; Godot imported scripts/assets and completed the rendered maximum-speed run. Long-duration population balance and sustained days/weeks of execution remain unverified. At this short-sample rate one day would take about 19 minutes, one week about 2.2 hours; these are estimates, not guarantees. Launch the live project normally; no standalone export updated.

Repeat the maximum-speed sample using Godot with `--path godot --script tools/native/profile.gd -- --ecosystem-seed=18472 --maximum` (use an absolute script path when necessary). Raw measurements: `maximum-speed-results.json`.
