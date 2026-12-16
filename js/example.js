// Board behind the button "Beispiel laden", with official names only, so it fits every language
const EXAMPLE = {
  version: 1,
  style: 'eink',
  stops: [
    { id: '8507000', name: 'Bern', title: 'Bern', rows: [
      { lines: ['IC1'], label: 'St. Gallen', rail: true, via: [{ id: '8503000', name: 'Zürich HB' }],
        towards: ['8503000', '8503006', '8503016', '8506000'] },
      { lines: ['IC61'], label: 'Interlaken Ost', rail: true, via: [],
        towards: ['8507100', '8507483', '8507493', '8507492', '8507002', '8507003', '8507006'] },
      { lines: ['S1'], label: 'Thun', rail: true, via: [],
        towards: ['8516161', '8507002', '8507003', '8507005'] },
      { lines: ['S3'], label: 'Biel/Bienne', rail: true, via: [],
        towards: ['8516161', '8504410', '8504411', '8504412'] },
    ] },
    { id: '8507110', name: 'Bern, Zytglogge', title: 'Zytglogge', rows: [
      { lines: ['9'], label: 'Bern Wankdorf, Bahnhof', rail: false, via: [],
        towards: ['8590020', '8590021', '8508075', '8589000'] },
      { lines: ['9'], label: 'Wabern, Tram-Endstation', rail: false, via: [],
        towards: ['8588989', '8576646', '8579896', '8589991'] },
      { lines: ['12'], label: 'Bern, Zentrum Paul Klee', rail: false, via: [],
        towards: ['8590032', '8590033', '8590034', '8590035'] },
    ] },
  ],
};
