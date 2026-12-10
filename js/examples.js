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
    id: 'four-way',
    label: 'Four rules, four winners',
    abif: `# Plurality, IRV, Borda and Condorcet each elect a different candidate:
# plurality D, IRV A, Borda B, Condorcet winner C.
{"title": "Four rules, four winners"}
25:A>C>B>D
22:B>A>C>D
26:C>B>A>D
27:D>B>C>A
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
  {
    id: 'legrand-cycle',
    label: 'LeGrand: leader rule cycles',
    abif: `# An example by Rob LeGrand where the leader rule need not converge.
# B is the Condorcet winner. Under the leader rule, poll (B, C) is a fixed point, but the polls
# (A,B) -> (C,B) -> (D,B) -> (A,B) form a closed cycle that 9 of the 12 starting polls fall into,
# so from most starting polls B never takes the lead.
{"title": "LeGrand: nonconvergent leader rule"}
16:A>D>C>B
17:A>B>D>C
21:B>C>A>D
18:C>B>A>D
13:D>B>C>A
14:D>C>A>B
`,
  },
  {
    id: 'ak2022special',
    label: 'Alaska 2022 special (House)',
    abif: `# Alaska 2022 special general election for U.S. House (RCV).
# IRV elects Peltola; Begich is the Condorcet winner and Palin the Condorcet loser.
{"title": "Alaska 2022 special (House)"}
=Peltola:[Mary Peltola]
=Begich:[Nick Begich]
=Palin:[Sarah Palin]
47407:Peltola>Begich>Palin
34049:Palin>Begich>Peltola
27053:Begich>Palin>Peltola
23747:Peltola
21272:Palin
15467:Begich>Peltola>Palin
11290:Begich
4645:Peltola>Palin>Begich
3652:Palin>Peltola>Begich
`,
  },
  {
    id: 'ak2022general',
    label: 'Alaska 2022 general (House)',
    abif: `# Alaska 2022 general election for U.S. House (RCV), three-candidate summary.
# Peltola wins under IRV and is also the Condorcet winner.
{"title": "Alaska 2022 general (House)"}
=Peltola:[Mary Peltola]
=Begich:[Nick Begich]
=Palin:[Sarah Palin]
66349:Peltola
55013:Peltola>Begich>Palin
43072:Begich>Palin>Peltola
42941:Palin>Begich>Peltola
22751:Palin
13950:Begich
8424:Peltola>Palin>Begich
7477:Begich>Peltola>Palin
3707:Palin>Peltola>Begich
`,
  },
  {
    id: 'burlington2009',
    label: 'Burlington 2009 mayor',
    abif: `# Burlington, Vermont 2009 mayoral election (IRV), three-candidate summary.
# Plurality elects Wright, IRV elects Kiss; Montroll is the Condorcet winner.
{"title": "Burlington 2009 mayor"}
=Kiss:[Bob Kiss]
=Montroll:[Andy Montroll]
=Wright:[Kurt Wright]
2043:Kiss>Montroll>Wright
1510:Wright>Montroll>Kiss
1332:Montroll>Kiss>Wright
1289:Wright
767:Montroll>Wright>Kiss
568:Kiss
495:Wright>Kiss>Montroll
455:Montroll
370:Kiss>Wright>Montroll
`,
  },
  {
    id: 'oakland2022',
    label: 'Oakland 2022 School Director D4',
    abif: `# November 2022 Oakland School Director, District 4 (RCV), write-ins excluded.
# Plurality elects Resnick, IRV elects Hutchinson; there is no Condorcet winner:
# Manigo beats Hutchinson, Hutchinson beats Resnick, Resnick beats Manigo.
{"title": "Oakland 2022 School Director D4"}
=Hutchinson:[Mike Hutchinson]
=Manigo:[Pecolia Manigo]
=Resnick:[Nick Resnick]
3563:Hutchinson>Manigo>Resnick
2337:Hutchinson>Resnick>Manigo
2327:Hutchinson
4194:Manigo>Hutchinson>Resnick
2150:Manigo>Resnick>Hutchinson
1846:Manigo
3095:Resnick>Hutchinson>Manigo
3180:Resnick>Manigo>Hutchinson
3740:Resnick
`,
  },
  {
    id: 'sass',
    label: 'IRV monotonicity failure, by Sass (7 candidates)',
    abif: `# An example by Sass: 20 voters, 7 candidates.
# Video: https://youtu.be/JjYNGYb2uCc
# B is the Condorcet winner, yet IRV elects C. IRV is not monotonic here: two voters
# ranking C higher would elect E, and one voter moving E up past B would elect B.
{"title": "IRV monotonicity failure (example by Sass)"}
1:A>B>D>F>E
1:A>B>D>G>E
1:A>B>E>F>D
1:A>B>G>F>E
1:B>D>F>E>G
1:B>E>G>F>D
1:B>E>G>D>F
1:B>F>D>G>E
1:B>G>E>D>F
1:C>B>D>G>F
1:C>B>F>G>E
1:C>B>G>D>E
1:C>B>G>F>D
1:D>C>B>G>E
1:E>C>B>G>F
1:E>D>A>B>F
1:E>F>G>A>B
1:E>G>D>C>B
1:F>C>B>D>E
1:G>D>A>B>E
`,
  },
  {
    id: 'tims1985',
    label: 'TIMS 1985 experimental ballots',
    abif: `# The Institute of Management Sciences (TIMS) 1985 presidential election:
# experimental ranked ballots.
{"title": "TIMS 1985 experimental ballots"}
495:C>B>A
340:B>C>A
294:B>A>C
168:C>A>B
73:A>B>C
66:A>C>B
61:C
58:B
7:A
`,
  },
];
