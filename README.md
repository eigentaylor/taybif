# taybif

**An in-browser election analyzer for [ABIF](https://electowiki.org/wiki/ABIF) ballot files.**

Paste or open an ABIF file and taybif shows the usual single-winner results next to approval-voting analyses that are hard to find elsewhere:

- **Condorcet**: pairwise matrix, Condorcet winner/loser, Smith set, and a full ranking by Ranked Pairs (default), Schulze, Minimax or Copeland
- **Instant-runoff voting**: round-by-round table with transfers and exhausted ballots
- **Plurality** and **Borda count**
- **Approval: critical strategy profiles** (Brams & Sanver 2006): which candidates can win under sincere approval voting, and whether each outcome is unstable, stable (Nash) or strongly stable
- **Approval: leader-rule poll dynamics** (Laslier 2009): a graph of how polls lead to polls when every voter follows the leader rule, with fixed points, cycles and attractors highlighted
- **Approval: poll-assumption dynamics**: the same kind of graph when each voter approves whichever of the two frontrunners they prefer, plus everyone ranked above it (a voter with `C > X > L` approves only `C`, where the leader rule would approve `C` and `X`). Polls are unordered pairs of frontrunners.

Both dynamics graphs mark the **starting poll**: the top two when everyone casts an admissible bullet vote (their top choice, or all tied top choices). They also show which attractors the dynamics can reach from it.

Ties on ballots (`A=B`) and unranked candidates are fully supported. You choose how indifference is handled in the approval analyses: Brams–Fishburn or strict sincerity, what a voter does when indifferent between the two frontrunners (leader rule: approve the leader or not; poll assumption: approve both or neither), and whether ballots are kept admissible. See **[docs.html](docs.html)** for the details of every method and setting.

Everything runs client-side; no ballot data leaves the browser. The **Copy share link** button encodes the ballots and settings into the URL.

## Using it

Open the hosted page, pick an example from **Load example…**, or paste your own ABIF:

```
{"title": "Tennessee capital"}
=Memph:[Memphis, TN]
=Nash:[Nashville, TN]
=Chat:[Chattanooga, TN]
=Knox:[Knoxville, TN]
42:Memph>Nash>Chat>Knox
26:Nash>Chat>Knox>Memph
15:Chat>Knox>Nash>Memph
17:Knox>Chat>Nash>Memph
```

## Development

The site is plain HTML, CSS and native ES modules. There is no build step and there are no dependencies.

```sh
npm start        # serves the site at http://localhost:8000 (PORT=xxxx npm start to change)
npm test         # unit tests (node:test, Node 18+)
```

`npm start` runs `tools/serve.js`, a tiny zero-dependency static server, so there is nothing to install.
Any other static server works too, as long as it serves `.js` as `text/javascript`. Python's stock `http.server`
doesn't always do that on Windows, and browsers then refuse to load the modules.

| Path | Contents |
|---|---|
| `js/abif.js` | ABIF parser (abif-v0.31 grammar) |
| `js/profile.js` | ballots → weak orders, voter types |
| `js/methods/` | plurality, IRV, Borda, pairwise and Condorcet methods |
| `js/approval.js` | sincere / admissible ballot construction, CSP classification, stability |
| `js/leader.js` | poll dynamics for the leader rule (ordered polls) and poll assumption (unordered polls) |
| `js/render/` | DOM and SVG rendering |
| `js/analyze.js` | runs everything; DOM-free, so usable from Node |
| `tests/` | `node:test` suite, including the worked examples from Brams & Sanver (2006) |

### Deploying to GitHub Pages

Push to GitHub, then **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`**. The `.nojekyll` file makes Pages serve the files as they are.

## Roadmap

- STAR / score-based analyses using ABIF ratings.

## Acknowledgements

Many thanks to **Rob Lanphier** and the ABIF contributors for the ABIF format and its tooling
([electorama/abif](https://github.com/electorama/abif), [abiftool](https://github.com/electorama/abiftool),
the [ABIF web tool](https://abif.electorama.com/awt)). A shared, readable ballot format is what makes a tool like this easy to build.

## References

- Brams, S. J. & Fishburn, P. C. (1978). Approval Voting. *American Political Science Review* 72(3).
- Brams, S. J. & Sanver, M. R. (2006). Critical strategies under approval voting: Who gets ruled in and ruled out. *Electoral Studies* 25.
- Alós-Ferrer, C. & Buckenmaier, J. (2018). Strictly Sincere Best Responses under Approval Voting and Arbitrary Preferences. University of Zurich WP 302.
- Laslier, J.-F. (2009). The Leader Rule: A Model of Strategic Approval Voting in a Large Electorate. *Journal of Theoretical Politics* 21(1).

## License

[MIT](LICENSE)
