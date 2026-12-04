// Built-in example elections (ABIF text).

export const EXAMPLES = [
  {
    id: 'tennessee',
    label: 'Tennessee capital (classic)',
    abif: `# The classic "Tennessee capital" example: plurality, IRV and Condorcet all disagree.
{"title": "Tennessee capital"}
=Memph:[Memphis, TN]
=Nash:[Nashville, TN]
=Chat:[Chattanooga, TN]
=Knox:[Knoxville, TN]
42:Memph>Nash>Chat>Knox
26:Nash>Chat>Knox>Memph
15:Chat>Knox>Nash>Memph
17:Knox>Chat>Nash>Memph
`,
  },
  {
    id: 'ties',
    label: 'Ties and truncation',
    abif: `# Ballots with ties (=) and unranked candidates (implicitly tied for last).
{"title": "Ties and truncation demo"}
=A:[Alice]
=B:[Bob]
=C:[Carol]
=D:[Dave]
30:A>B=C
25:B>C>A
20:C>B
15:D>A=B=C
10:A=B>D
`,
  },
  {
    id: 'bs1',
    label: 'Brams–Sanver Example 1',
    abif: `# Brams & Sanver (2006), Example 1.
# AV outcomes: a, b (unique) and {b, c} (tie). d is a Pareto candidate but not an AV outcome.
# b is the Condorcet winner (strongly stable); a is stable but not strongly stable.
{"title": "Brams-Sanver Example 1"}
3:a>b>c>d
2:b>c>a>d
2:d>b>c>a
`,
  },
  {
    id: 'bs2',
    label: 'Brams–Sanver Example 2 (Condorcet loser wins)',
    abif: `# Brams & Sanver (2006), Example 2.
# a is the Condorcet loser yet an AV outcome; every candidate is an AV outcome.
{"title": "Brams-Sanver Example 2"}
3:a>b>c
2:b>c>a
2:c>b>a
`,
  },
  {
    id: 'bs5',
    label: 'Brams–Sanver Example 5 (stability)',
    abif: `# Brams & Sanver (2006), Example 5.
# a and b are AV outcomes but unstable; c (Condorcet winner) is strongly stable.
{"title": "Brams-Sanver Example 5"}
4:a>c>b
2:b>c>a
3:c>b>a
`,
  },
  {
    id: 'bs7',
    label: 'Brams–Sanver Example 7 (Condorcet cycle)',
    abif: `# Brams & Sanver (2006), Example 7: the Condorcet paradox.
# Every non-tied AV outcome is unstable.
{"title": "Brams-Sanver Example 7"}
1:a>b>c
1:b>c>a
1:c>a>b
`,
  },
  {
    id: 'bs8',
    label: 'Brams–Sanver Example 8 (stable Condorcet loser)',
    abif: `# Brams & Sanver (2006), Example 8.
# a is the Condorcet loser yet a stable AV outcome; b is the Condorcet winner (strongly stable).
{"title": "Brams-Sanver Example 8"}
3:a>b>c>d>e
1:b>c>d>e>a
1:c>d>e>b>a
1:d>e>b>c>a
1:e>b>c>d>a
`,
  },
];
