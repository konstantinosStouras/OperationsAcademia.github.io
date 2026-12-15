/* ---------------------------------------------------------------------------
   Operations Academia — one spelling per university, school and department.

   ONE definition, loaded by BOTH sides, exactly like oa-countries.js:

     the browser   <script src="assets/oa-schools.js">  -> window.OASchools
     the build     createRequire(...)('.../oa-schools.js') -> module.exports

   WHY THIS EXISTS. The university, the school and the department were free
   text on the old Google Form and in the spreadsheets the archive was
   imported from, so ONE department arrived under half a dozen names. Tulane
   alone was posted as "Freeman School of Business", "Freeman School of
   Business, Management Science", "Freeman School of Business, Management
   Sciences Area", "A.B. Freeman School of Business, Management Science
   Department" and "A. B. Freeman School of Business / Management Sciecne" —
   five spellings of one place, five entries in every filter, and a reader who
   searches the archive for "tulane" cannot tell they are the same department.

   WHAT IS CANONICAL. The full, official spelling of the university and the
   school ("A. B. Freeman School of Business", "United States"-style fullness),
   and for the department the BARE NAME of the field it covers: "Management
   Science", not "Management Science Department", "Management Sciences Area"
   or "Department of Management Science". The wrapper word is how a school
   happens to organise itself — department, area, group, division, discipline —
   and it is precisely what differs between two people describing the same
   unit, so it is not part of the name we publish. The school it sits under is
   already the neighbouring field.

   canon() NEVER INVENTS. A value this file has never seen comes back cleaned
   and generically normalised but otherwise untouched, so a school that opens a
   brand new department is still postable and still published under the name
   its poster gave it.

   ADD A VARIANT HERE, NEVER BY HAND-EDITING data/. jobs.json is rebuilt from
   Firestore every morning, so a patched row comes back the next day, whereas
   an alias fixes it permanently and for every past row at the same time —
   exactly the rule oa-countries.js states for countries.
   --------------------------------------------------------------------------- */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OASchools = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------ universities

     Only the ones that arrived twice. The canonical spelling is the full one,
     accents and all. */
  var INSTITUTION_ALIASES = {
    /* UB's official naming guide uses University at Buffalo as its formal
       academic name; the SUNY modifier and legal name denote the same place. */
    'University at Buffalo - The State University of New York': 'University at Buffalo',
    'University at Buffalo, The State University of New York': 'University at Buffalo',
    'State University of New York at Buffalo': 'University at Buffalo',
    /* Keep existing correction addresses while the directory displays the
       explicitly verified full university name. */
    'Virginia Polytechnic Institute and State University': 'Virginia Tech',
    'University of California Berkeley': 'University of California, Berkeley',
    'UC Berkeley': 'University of California, Berkeley',
    'KU LEUVEN': 'KU Leuven',
    'Ozyegin University': 'Özyeğin University',
    /* IESE is the business school of the University of Navarra and posts
       under its own name; the bare acronym is the same institution (owner,
       2026-11-02), so the two directory cards and the map search fold into
       one. The University of Navarra seed card keeps IESE as its school. */
    'IESE': 'IESE Business School',
    /* The site's Universidad de los Andes is the Chilean one (owner,
       2026-11-02). The reviewed map evidence names it with its country, so
       that spelling folds into the directory's bare name and the two read as
       one university; alumni rows that name the Bogota university by the same
       bare words are left as they are rather than relabelled. */
    'Universidad de los Andes (Chile)': 'Universidad de los Andes',
    'Universidad de los Andes, Chile': 'Universidad de los Andes',
    'Ozyegin Universitesi': 'Özyeğin University',
    'NUS': 'National University of Singapore',
    'CUHK': 'The Chinese University of Hong Kong',
    'HKUST': 'The Hong Kong University of Science and Technology',
    'Penn State': 'The Pennsylvania State University',
    'Penn State University': 'The Pennsylvania State University',
    'UCLA': 'University of California, Los Angeles',
    'Institut Mines-Telecom Business School': 'Institut Mines-Télécom',
    'Institut Mines-Télécom Business School': 'Institut Mines-Télécom',
    /* the Universities directory's own second name for it; dropAcronym will
       not touch a mixed-case "(CityU)", because that is the shape of the
       "(Shenzhen)" that marks a genuinely different campus */
    'City University of Hong Kong (CityU)': 'City University of Hong Kong',

    /* ONE UNIVERSITY, WRITTEN TWO WAYS. institutionKey folds away a trailing
       acronym and a leading "The", which is enough for most of the directory's
       second names — but not for a name whose PARTS were reordered, or where
       one spelling drops the "at". The seed of the world's operations schools
       (assets/oa-institutions.js) writes Baruch the other way round, and the
       two Illinois campuses arrived under both of their own house styles, so
       the picker offered each place twice with the postings on one row and the
       departments on the other. */
    'City University of New York, Baruch College':
      'Baruch College, The City University of New York (CUNY)',
    'University of Illinois Urbana-Champaign': 'University of Illinois at Urbana-Champaign',
    'Uni. of Illinois at Urbana-Champaign (Gies)': 'University of Illinois at Urbana-Champaign',
    'University of Illinois Chicago': 'University of Illinois at Chicago',

    /* Owner, 2026-08-18. Two universities the source directory named with an
       aside of its own, and the spellings the site had collected beside them. */
    'Western University (Canada) / University of Western at London, Ontario': 'Western University',
    'City St George\'s, University of London': 'University of London',
    'City St. George\'s, University of London': 'University of London',
    'The University of Melbourne': 'University of Melbourne',
    'University of Texas at San Antonio': 'UT San Antonio',
    'The University of Texas at San Antonio': 'UT San Antonio',

    /* The OM-list merge (2026-08-24) turned up archived postings holding a
       university under its LONG-FORM or fused name while the site's own card
       carries the name everyone uses — two cards for one place. The name
       kept is the site's card's own; a long form nobody says ("Institut
       Européen d'Administration des Affaires") is the alias, not the name.
       ESSEC goes the same way as ISB: the university is "ESSEC", and "ESSEC
       Business School" is the school group on its card. */
    'Institut Européen d\'Administration des Affaires (INSEAD)': 'INSEAD',
    'École des Hautes Études commerciales (HEC) Paris': 'HEC Paris',
    'École des Hautes Études commerciales (HEC) de Montréal': 'HEC Montréal',
    'ESSEC Business School': 'ESSEC',
    /* KAIST is its own official name (since 2008), and the site's card and
       the OM list both use it; "(PolyU)" is the mixed-case-bracket shape
       dropAcronym deliberately leaves alone (the CityU precedent above). */
    'Korea Advanced Institute of Science and Technology (KAIST)': 'KAIST',
    'The Hong Kong Polytechnic University (PolyU)': 'The Hong Kong Polytechnic University'
  };

  /* ---------------------------------------------------------------- schools

     The spelling each school is published under. Everything here is either a
     name that turned up in two forms or a name whose official form is fuller
     than the one that was posted. Folding (below) already merges the pure
     punctuation variants — "C.T. Bauer" and "C. T. Bauer" are one key — so
     those need only ONE entry, naming the form to keep. */
  var SCHOOL_LIST = [
    'The Grainger College of Engineering',
    'A. B. Freeman School of Business',
    'C. T. Bauer College of Business',
    'Eli Broad College of Business',
    'Imperial College Business School',
    'Knauss School of Business',
    'Stephen M. Ross School of Business',
    'UCL Global Business School for Health',
    'UCL School of Management'
  ];

  /* A school field that names a department too, where no separator says so.
     The pair is what the row becomes. */
  var FUSED_SCHOOLS = {
    /* Official college-name punctuation, checked 2026-10-25:
       https://cset.mnsu.edu/departments/computer-information-science/ */
    'College of Science, Engineering and Technology':
      { school: 'College of Science, Engineering and Technology', unit: '' },
    'College of Science, Engineering & Technology':
      { school: 'College of Science, Engineering and Technology', unit: '' },
    'College of Science, Engineering, and Technology':
      { school: 'College of Science, Engineering and Technology', unit: '' },
    'College of Science, Engineering and Technology, Computer Information Science':
      { school: 'College of Science, Engineering and Technology', unit: 'Computer Information Science' },
    /* A comma inside Taejae's school name does not introduce a department.
       https://taejae.ac.kr/academics/what-learn */
    'School of Arts, Sciences and Technology':
      { school: 'School of Arts, Sciences and Technology', unit: '' },
    /* Official school titles contain these commas; they do not introduce a
       department. Checked 2026-10-12: wlu.edu/the-williams-school,
       cunef.edu/en/about-us/academic-organisation/, warwick.ac.uk/fac/sci/. */
    'Williams School of Commerce, Economics and Politics':
      { school: 'Williams School of Commerce, Economics and Politics', unit: '' },
    'School of Business, Economics and Law':
      { school: 'School of Business, Economics and Law', unit: '' },
    'Faculty of Natural, Mathematical and Engineering Sciences':
      { school: 'Faculty of Natural, Mathematical and Engineering Sciences', unit: '' },
    'Faculty of Science, Engineering and Medicine':
      { school: 'Faculty of Science, Engineering and Medicine', unit: '' },
    'Ross School of Business Technology and Operations':
      { school: 'Stephen M. Ross School of Business', unit: 'Technology and Operations Management' },
    'Faculty of Business-Operations Management':
      { school: 'Faculty of Business', unit: 'Operations Management' },
    /* The workbook put Houston's institute where the school goes. It is a unit
       INSIDE the Bauer college, and the posting itself is the college's
       Decision and Information Sciences department (owner, 2026-08-18) —
       so the value names both, which is what this table is for. */
    'Bauer Human-Centered AI Institute':
      { school: 'C. T. Bauer College of Business',
        unit: 'Department of Decision and Information Sciences' },
    /* A SLASH, and both halves are names the site already publishes: the
       vocabulary carries Healthcare Management as a department of the Jindal
       school, so this is a join rather than a judgement about what anything
       is called. It goes here rather than in SCOPED_SCHOOL_ALIASES beside
       Purdue's slash pair because Purdue's two halves are one school under
       its old name and its new one, where this one names a school AND a
       department — collapsing it to the school alone would throw the
       department away, and the row that carries it gave no other. */
    'Naveen Jindal School of Management/Healthcare Management Area':
      { school: 'Naveen Jindal School of Management', unit: 'Healthcare Management' },
    /* THE HYPHEN IS PART OF THE NAME, not a separator: Paris-La Defense is the
       business district the school is named after, so the value names ONE
       school and no department. Left to the separator guess, the archive's
       splitter read it as a school called "...Paris" with a department called
       "La Defense" (a 2026-09-22 posting, the selftest's fused-name sweep).
       The entry keeps what the poster typed, which is what the three-column
       canon already publishes, so no posting moves; data/vocab.json, which
       had carried the mis-split into the pickers, is rebuilt from it. */
    'Leonard de Vinci Business School Paris-La Defense':
      { school: 'Leonard de Vinci Business School Paris-La Defense', unit: '' }
  };

  /* A value that names the UNIVERSITY AND A SCHOOL in the university's own
     box. `schoolInParens` lifts one out on its own when the bracket says
     "School", "College", "Faculty" or "Academy" — an INSTITUTE is none of
     those, and adding the word to that list would start lifting research
     institutes out of names all over the site, so the one case is curated.

     It matters because of what happens otherwise: this posting's ONLY
     department was "Artificial Intelligence (AI) and healthcare", which the
     owner has ruled is a research topic and not a department. Take it away and
     the row has no school and no department left, and a posting with neither
     is not publishable — the site would have dropped a live posting to honour
     a naming decision. The institute is what the posting is actually in. */
  var FUSED_INSTITUTIONS = {
    /* The workbook wrote the institute into the university's box and gave no
       school and no department. The owner has since named all three (the
       advertisement is for a Professor of Practice in Decision and Information
       Sciences), so the split yields the college AND the department — `unit` is
       used only where the row itself named none. */
    'University of Houston (Bauer Human-Centered AI Institute)': {
      institution: 'University of Houston',
      school: 'C. T. Bauer College of Business',
      unit: 'Department of Decision and Information Sciences',
    },

    /* Two archive rows the OM-list merge turned up (2026-08-24) whose
       university box names the school too — each was standing as a second
       card beside the university's own. The bracket form is not lifted
       automatically because "(CUHK Business School)" has the same shape as
       the "(Shenzhen)" that marks a genuinely different campus — curated,
       like everything in this table. */
    'The Chinese University of Hong Kong (CUHK Business School)': {
      institution: 'The Chinese University of Hong Kong',
      school: 'CUHK Business School',
    },
    'University of Utah, David Eccles School of Business': {
      institution: 'University of Utah',
      school: 'David Eccles School of Business',
    },

    /* The 2026 workbook writes several universities with their school in the
       same box — "(Stern)", "(Wharton)", a colon, or the school standing
       alone as if it were the university. Each splits to the site's card and
       the school's canonical name; the row's own School box, where it says
       anything, still wins (`assemble` reads the split fill-empty). */
    'New York University (Stern)': {
      institution: 'New York University',
      school: 'Leonard N. Stern School of Business',
    },
    'University of Pennsylvania (Wharton)': {
      institution: 'University of Pennsylvania',
      school: 'The Wharton School',
    },
    'University of Miami (Herbert)': {
      institution: 'University of Miami',
      school: 'Miami Herbert Business School',
    },
    'University of South Carolina (Darla Moore)': {
      institution: 'University of South Carolina',
      school: 'Darla Moore School of Business',
    },
    'Darla Moore School of Business': {
      institution: 'University of South Carolina',
      school: 'Darla Moore School of Business',
    },
    'Southern Methodist University: Cox School of Business': {
      institution: 'Southern Methodist University',
      school: 'Edwin L. Cox School of Business',
    },
    'Iowa State University (Ivy)': {
      institution: 'Iowa State University',
      school: 'Ivy College of Business',
    },
    'Iowa State University (College of Business)': {
      institution: 'Iowa State University',
      school: 'Ivy College of Business',
    },
    'Ivey Business School': {
      institution: 'Western University',
      school: 'Ivey Business School',
    },
    'Ivey Business School, Western University': {
      institution: 'Western University',
      school: 'Ivey Business School',
    }
  };

  /* WHERE A DEPARTMENT SITS, when the row does not say. Some postings arrive
     with a university and a department and no school between them — the
     tracking workbook has no column for it — so the site showed the posting
     with a department floating under the university, and the school the
     department is actually in was missing from the card and from the filters.

     The canon cannot infer this: a department name is not enough to name its
     school, and guessing would file postings under schools nobody named. So
     it is curated, one line per (university, department), and consulted ONLY
     when the school field is empty — a row that names its own school always
     keeps it.

     Keyed by the CANONICAL names, since that is what `assemble` has by the
     time it asks. */
  var UNIT_HOME = {
    'Miami University': { 'Department of Information Systems and Analytics': 'Farmer School of Business' },
    'Idaho State University': { 'Management': 'College of Business' },
    'Washington University in St. Louis': { 'Supply Chain, Operations and Technology': 'Olin Business School' },
    'University of Illinois at Urbana-Champaign': {
      'Industrial and Enterprise Systems Engineering': 'The Grainger College of Engineering',
      'Business Administration': 'Gies College of Business',
      'Information Systems, Operations, Supply Chain, and Analytics': 'Gies College of Business'
    },
    'UT San Antonio': { 'Operations and Analytics Department': 'Carlos Alvarez College of Business' },
    'University of Houston': {
      'Department of Decision and Information Sciences': 'C. T. Bauer College of Business',
      'The Bauer Human-Centered Artificial Intelligence Institute': 'C. T. Bauer College of Business'
    }
  };

  /* Some short forms only mean one school AT ONE UNIVERSITY: "Business
     School" is Mannheim's own name for its school and NUS's shorthand for the
     NUS Business School, so the university has to be known before they can be
     told apart. Keyed by university, then by the name as posted. */
  var SCOPED_SCHOOL_ALIASES = {
    'University of Rochester': {
      'W. E. Simon Graduate School of Business Administration': 'Simon Business School'
    },
    'University of Illinois at Urbana-Champaign': {
      'Grainger College of Engineering': 'The Grainger College of Engineering'
    },
    /* Scoped to this university: UWE also has a Bristol Business School.
       https://www.bristol.ac.uk/business-school/ */
    'University of Bristol': {
      'Bristol Business School': 'University of Bristol Business School'
    },
    /* Official title checked 2026-10-12: https://www.usm.edu/business/ */
    'University of Southern Mississippi': {
      'College of Business': 'College of Business and Economic Development'
    },
    'Yale University': { 'Yale School of Management': 'School of Management' },
    'Auburn University': {
      'Harbert College of Business': 'Raymond J. Harbert College of Business'
    },
    'George Mason University': {
      'Costello College of Business': 'Donald G. Costello College of Business',
      'School of Business': 'Donald G. Costello College of Business'
    },
    'Iowa State University': {
      'Ivy College of Business': 'Debbie and Jerry Ivy College of Business',
      'College of Business': 'Debbie and Jerry Ivy College of Business'
    },
    'National University of Singapore': { 'Business School': 'NUS Business School' },
    'Özyeğin University': { 'School of Business': 'Faculty of Business' },
    /* A standalone school's card is labelled generically "School of Business"
       by the OM-list-descended sources; at ISB the site's postings name the
       school after itself, and that fuller name wins (2026-08-24). */
    'Indian School of Business': { 'School of Business': 'Indian School of Business' },

    /* ONE SCHOOL, WRITTEN TWO WAYS. The site's own Universities directory and
       the seed of the world's operations schools (assets/oa-institutions.js)
       were compiled by different hands, so a school arrived under its short
       name from one and its full one from the other — MIT's "Sloan School of
       Management" beside "MIT Sloan School of Management", Berkeley's "Haas"
       beside "Walter A. Haas", Toronto's "Rotman" beside "Joseph L. Rotman" —
       and the picker listed both, which is precisely the duplication the
       vocabulary exists to end.

       The name kept is the FULL OFFICIAL one, as with universities, EXCEPT
       where the longer string is not a fuller name but a parenthetical
       acronym ("(HBS)"), a campus note, or two names fused with a slash;
       where a school has been renamed, the CURRENT name wins (Purdue's
       Krannert became the Mitchell E. Daniels, Jr. School of Business in
       2023; Miami's School of Business Administration became Miami Herbert
       in 2019); and where the OWNER has ruled that the school's own short
       name is the one the site uses (Berkeley's Haas, 2026-09-14: the
       maintainer tried to keep "Haas School of Business" on a review card
       and the canon put "Walter A. Haas" back every time, so the short name
       is the canonical one and the long one is its alias).

       They are SCOPED because most of these short forms are generic — a
       global "College of Business" alias would rename every university's. */
    'Binghamton University': { 'SUNY (School of Management)': 'School of Management' },
    'Clemson University': { 'College of Business': 'Wilbur O. and Ann Powers College of Business' },
    'Erasmus University Rotterdam': { 'Rotterdam School of Management (RSM)': 'Rotterdam School of Management' },
    'Georgia State University': { 'Robinson College of Business': 'J. Mack Robinson College of Business' },
    'Harvard University': { 'Harvard Business School (HBS)': 'Harvard Business School' },
    /* A PARENTHETICAL NOTE, and the rule above says the short name wins: the
       faculty is called the Faculty of Business, and "(incl. Logistics and
       Maritime Studies)" annotates a department the SAME record already
       carries as its own — it is a note about the faculty, not its name. Both
       hand-compiled sources spell it the long way (oa-institutions.js and
       oa-omlist.js), so settling it here rather than in either module reaches
       both at once, survives a regeneration of either, and canonicalises a
       posting typed with the annotation too.

       Found the hard way on 2026-08-25: somebody posted a job there and named
       the faculty correctly, the two spellings met in data/directory.json, and
       a near-duplicate sweep that was still fatal in the publishing role took
       the whole site's data offline-stale for five consecutive builds. The
       sweep is a warning there now; this is the half that settles the pair. */
    'Hong Kong Polytechnic University': {
      'Faculty of Business (incl. Logistics and Maritime Studies)': 'Faculty of Business' },
    'Lehigh University': { 'College of Business and Economics': 'College of Business' },
    'Massachusetts Institute of Technology': { 'Sloan School of Management': 'MIT Sloan School of Management' },
    'Nanyang Technological University': { 'Nanyang Business School (NBS)': 'Nanyang Business School' },
    'Purdue University': {
      'Krannert School of Management': 'Mitchell E. Daniels, Jr. School of Business',
      'Mitchell E. Daniels, Jr. School of Business / Krannert School of Management':
        'Mitchell E. Daniels, Jr. School of Business'
    },
    'Rice University': { 'Jones Graduate School Of Business': 'Jesse H. Jones Graduate School of Business' },
    'Southern Methodist University': { 'Cox School of Business': 'Edwin L. Cox School of Business' },
    'Temple University': { 'Fox School of Business and Management': 'Fox School of Business' },
    'The Chinese University of Hong Kong': { 'CUHK Business School (Hong Kong)': 'CUHK Business School' },
    'The Ohio State University': { 'Fisher College of Business': 'Max M. Fisher College of Business' },
    'Tilburg University': {
      'School of Economics and Management': 'Tilburg School of Economics and Management',
      '(TiSEM) School of Economics and Management (incl. Econometrics and Operations Research depts.)':
        'Tilburg School of Economics and Management'
    },
    'University of California, Berkeley': { 'Walter A. Haas School of Business': 'Haas School of Business' },
    'University of California, Riverside': {
      'School of Business Administration, A. Gary Anderson Graduate School of Management': 'School of Business'
    },
    'University of Mannheim': { 'Mannheim Business School': 'Business School' },
    'University of Miami': {
      'School of Business Administration': 'Miami Herbert Business School',
      'School of Business Administration / Herbert Business School': 'Miami Herbert Business School'
    },
    'University of Minnesota': { 'Carlson School of Management': 'Curtis L. Carlson School of Management' },
    'University of Nebraska - Lincoln': { 'College of Business Administration': 'College of Business' },
    'University of New South Wales': { 'Business School': 'UNSW Business School' },
    'University of Oregon': { 'Lundquist College of Business': 'Charles H. Lundquist College of Business' },
    /* The school's own name with its university appended, which is the campus
       note the rule above names: the short form is already in SCHOOL_LIST, so
       the long one was a second spelling of a school the site already lists.
       Two postings arrived under it. */
    'University of San Diego': {
      'Knauss School of Business at the University of San Diego': 'Knauss School of Business' },
    /* The same shape twice over — a parenthetical acronym AND a campus note —
       on a school SCHOOL_LIST already carries. One posting arrived under it
       (2026-09-23) and the fused-name sweep went red on the day's data. */
    'University College London': {
      'UCL Global Business School for Health (GBSH) at UCL East campus': 'UCL Global Business School for Health' },
    'University of Southern California': { 'Marshall School of Business (incl. Leventhal)': 'Marshall School of Business' },
    'University of Toronto': { 'Rotman School of Management': 'Joseph L. Rotman School of Management' },
    'University of Illinois at Chicago': { 'College of Business Administration': 'College of Business' },

    /* …and three more the OM-list merge turned up (2026-08-24): the archive
       and the postings had been carrying these schools short and full as two
       groups on one card. The FULL OFFICIAL name wins, as throughout. */
    'University of Cincinnati': { 'Lindner College of Business': 'Carl H. Lindner College of Business' },
    'University of Oklahoma': { 'Price College of Business': 'Michael F. Price College of Business' },
    'University of Washington': { 'Foster School of Business': 'Michael G. Foster School of Business' },

    /* …and two the same request turned up that a SUBSTRING check cannot see,
       because the two spellings put the same words in a different order:
       "Michael Smurfit Graduate Business School" beside "UCD Michael Smurfit
       Graduate School of Business", and Olin twice. Neither string contains
       the other, so only comparing the DISTINCTIVE words — dropping the
       generic ones and the university's own name and initials — finds them. */
    'University College Dublin': {
      'UCD Michael Smurfit Graduate School of Business': 'Michael Smurfit Graduate Business School'
    },
    'Washington University in St. Louis': { 'Olin School of Business': 'Olin Business School' },

    /* Owner, 2026-08-18, naming five more places whose entry carried the source
       directory's own editorial aside — "(formerly Cass Business)", "(Incl.
       Dyson and Nolan)" — or a short form nobody writes out. */
    'University of London': {
      'Bayes Business School (formerly Cass Business)': 'Bayes Business School',
      'Bayes Business School, Faculty of Management': 'Bayes Business School',
      'Cass Business School': 'Bayes Business School'
    },
    'Cornell University': {
      'Cornell SC Johnson College of Business, Cornell Peter and Stephanie Nolan School of Hotel Administration':
        'Cornell Peter and Stephanie Nolan School of Hotel Administration',
      'SC Johnson College of Business, Johnson Graduate School of Management (Incl. Dyson and Nolan)':
        'Cornell SC Johnson College of Business',
      /* the Johnson school is INSIDE that college, and after the owner's
         ruling both carried the identical department — one group under two
         school names, which is the duplication the vocabulary exists to end */
      'Samuel Curtis Johnson Graduate School of Management': 'Cornell SC Johnson College of Business',
      'Johnson Graduate School of Management': 'Cornell SC Johnson College of Business'
    },
    'University of Melbourne': {
      'Melbourne Business School (Incl. Faculty of Business and Economics)': 'Melbourne Business School',
      'Melbourne Business School (Incl. Faculty of Business & Economics)': 'Melbourne Business School'
    },
    'Stanford University': {
      'Graduate School of Business': 'Stanford Graduate School of Business',
      'Graduate School of Business (GSB)': 'Stanford Graduate School of Business'
    },
    // HKU's faculty and its business-school brand name identify one school.
    // Verified 2026-11-13: ug.hkubs.hku.hk, Student Handbook 2025–2026.
    'The University of Hong Kong': {
      'School of Business': 'Faculty of Business and Economics',
      'HKU Business School': 'Faculty of Business and Economics',
      'Faculty of Business and Economics (HKU Business School)': 'Faculty of Business and Economics'
    },
    'The Chinese University of Hong Kong, Shenzhen': {
      'CUHK(SZ)': 'School of Management and Economics',
      'CUHK (SZ)': 'School of Management and Economics',
      'The School of Management and Economics (SME)': 'School of Management and Economics'
    }
  };

  var SCHOOL_ALIASES = {
    'Freeman School of Business': 'A. B. Freeman School of Business',
    'AB Freeman School of Business': 'A. B. Freeman School of Business',
    'Business School for Health': 'UCL Global Business School for Health',
    'Global Business School for Health': 'UCL Global Business School for Health',
    'Imperial Business School': 'Imperial College Business School',
    'Ross School of Business': 'Stephen M. Ross School of Business',
    'Booth School': 'Booth School of Business'
  };

  /* THE SCHOOL'S OWN NAME FOR ITS UNIT, where the generic rule below would
     take it away. The bare-field-name rule is right in general — "Department",
     "Area" and "group" are exactly what differs between two people naming one
     unit, which is what made Tulane read as five places — and it is wrong for
     these six, where the wrapper IS part of what the school calls the group:
     UT Dallas has an Operations Management AREA, Purdue a Supply Chain and
     Operations Management FACULTY, Yale an Operations DEPARTMENT.

     Supplied by the owner (2026-08-18), each settling a pair of names the site
     was carrying for ONE group. Keyed by university, like the school table
     above and safe for the same reason: no other school at any of these six
     carries one of these names (asserted in the selftest).

     A hit is TERMINAL — returned exactly as written, never put back through
     the wrapper rule that would undo it, and never through spell(), which
     turns " & " into " and " and would spoil Emory's own styling. Everywhere
     else the generic rule still applies, so a poster typing "Operations
     Management Department" at some other school still lands on the bare name. */
  var SCOPED_UNIT_ALIASES = {
    // Statistics is a group within TOPS, not a second department.
    // Verified 2026-11-13: stern.nyu.edu/.../academic-departments/tops/research
    'New York University': {
      'Technology, Operations and Statistics': 'Technology, Operations, and Statistics',
      'Technology, Operations, and Statistics (Statistics Group)': 'Technology, Operations, and Statistics'
    },
    // Owner's faculty-directory decisions, 2026-10-26. These also normalize new postings.
    'Miami University': {
      'Information Systems and Technology': 'Department of Information Systems and Analytics',
      'Information Systems and Analytics': 'Department of Information Systems and Analytics'
    },
    'Idaho State University': {
      'Marketing and Management': 'Management',
      'Marketing and Management, Supply Chain and Operations Management': 'Management'
    },
    'Washington University in St. Louis': {
      'Boeing Center for Supply Chain Innovation': 'Supply Chain, Operations and Technology',
      'Operations and Manufacturing Management': 'Supply Chain, Operations and Technology',
      'Supply Chain, Operations, and Technology': 'Supply Chain, Operations and Technology',
      'SCM/OM': 'Supply Chain, Operations and Technology'
    },
    'Microsoft': { 'Applied Science': 'Applied Sciences' },
    'Iowa State University': { 'IS/BA': 'Information Systems and Business Analytics' },
    // Official academic home: https://www.afit.edu/ens/faculty.cfm
    'Air Force Institute of Technology': {
      'Air Force Headquarters': 'Department of Operational Sciences',
      'Operational Sciences': 'Department of Operational Sciences'
    },
    /* Former Management and International Business department, now School
       of Management. Checked 2026-10-12: https://www.usm.edu/management/
       https://aquila.usm.edu/mang_intnlbus_fac_pubs/ */
    'University of Southern Mississippi': {
      'Management': 'School of Management',
      'Management and International Business': 'School of Management'
    },
    /* Imported hiring fields appended to their department, not new units.
       Official department titles checked 2026-10-12:
       https://mgt.mccoy.txst.edu/
       https://business.uni.edu/management/management-majors-minors-programs */
    'Texas State University': {
      'Management': 'Department of Management',
      'Management, Supply Chain Management': 'Department of Management'
    },
    'University of Northern Iowa': {
      'Management': 'Department of Management',
      'Management, Business Analytics and Applied Artificial Intelligence': 'Department of Management'
    },
    /* IOSA is an area within Business Administration. Keep the parent
       department distinct, and merge only the two names for this area.
       Checked 2026-10-12: https://giesbusiness.illinois.edu/business-administration/badm-areas-iosa */
    'University of Illinois at Urbana-Champaign': {
      'IS/OM/SCM/BA': 'Information Systems, Operations, Supply Chain, and Analytics',
      'OM&IS': 'Information Systems, Operations, Supply Chain, and Analytics',
      'Information Systems, Operations Management, Supply Chain Management, and Analytics':
        'Information Systems, Operations, Supply Chain, and Analytics',
      'Business Administration, Information Systems, Operations, Supply Chain, and Analytics':
        'Information Systems, Operations, Supply Chain, and Analytics',
      'Information Systems, Operations, Supply Chain and Analytics':
        'Information Systems, Operations, Supply Chain, and Analytics'
    },
    'Michigan State University': {
      /* The department encompasses logistics and operations; these imported
         research-field combinations are not separate departments. */
      'Supply Chain Management, Logistics': 'Supply Chain Management',
      'Supply Chain Management, Operations Management': 'Supply Chain Management'
    },
    'Católica Lisbon School of Business and Economics': {
      /* the OM list names the school's two operations groups BY CAMPUS —
         "(Lisbon)" and "(Porto)" — and the site's own unsuffixed entry is the
         Lisbon group, so the fuller campus-named form wins (2026-08-24) */
      'Operations and Data Science': 'Operations and Data Science (Lisbon)'
    },
    'Emory University': {              /* Goizueta Business School */
      'Information Systems and Operations Management': 'Information Systems & Operations Management',
      'Operations Management': 'Information Systems & Operations Management'
    },
    'Purdue University': {             /* Mitchell E. Daniels, Jr. School of Business */
      'Operations Management': 'Supply Chain and Operations Management Faculty',
      'Supply Chain and Operations Management': 'Supply Chain and Operations Management Faculty'
    },
    'The University of Texas at Dallas': {   /* Naveen Jindal School of Management */
      'Operations Management': 'Operations Management Area',
      'Supply Chain and Operations Management': 'Operations Management Area'
    },
    'University College Dublin': {     /* Michael Smurfit Graduate Business School */
      'Management': 'Management Area',
      'Operations Management': 'Management Area'
    },
    'University of Miami': {           /* Miami Herbert Business School */
      'Management': 'Management Area',
      'Management Science': 'Management Area'
    },
    'Cornell University': {            /* Cornell SC Johnson College of Business */
      'Operations, Technology and Information Management': 'Operations, Technology, and Information Management Area',
      'Operations Management': 'Operations, Technology, and Information Management Area'
    },
    'University of Melbourne': {       /* Melbourne Business School */
      'Business and Economics': 'Faculty of Business and Economics'
    },
    'Binghamton University': {         /* School of Management */
      'Operations and Business Analytics': 'Business Analytics and Operations'
    },
    'Stanford University': {           /* Stanford Graduate School of Business */
      'Operations and Information Technology': 'Operations, Information, and Technology (OIT) area',
      'Operations, Information and Technology': 'Operations, Information, and Technology (OIT) area'
    },
    'The University of Hong Kong': {   /* Faculty of Business and Economics */
      'Innovation and Information Management': 'Information and Innovation Management'
    },
    'The Chinese University of Hong Kong, Shenzhen': { /* School of Management and Economics */
      /* one unit written short (owner, 2026-08-23) — the full name is the
         department's own */
      'Operations Management': 'Information Systems and Operations Management'
    },
    'University of Houston': {         /* C. T. Bauer College of Business */
      'Decision and Information Sciences': 'Department of Decision and Information Sciences',
      'Decision & Information Sciences': 'Department of Decision and Information Sciences',
      'Bauer Human-Centered AI Institute': 'The Bauer Human-Centered Artificial Intelligence Institute',
      'Bauer Human-Centered Artificial Intelligence Institute':
        'The Bauer Human-Centered Artificial Intelligence Institute'
    },
    'University of Virginia': {        /* Darden School of Business */
      /* Darden has TWO departments today (owner, 2026-08-18) — this one and
         Technology and Operations Management. "Quantitative Analysis" is what
         the group was called before, and the Universities map still carried
         it, so the picker offered a third department that no longer exists. */
      'Quantitative Analysis': 'Data Analytics and Decision Sciences',
      'Quantitative Analytics': 'Data Analytics and Decision Sciences'
    },
    'UT San Antonio': {                /* Carlos Alvarez College of Business */
      'Operations and Analytics': 'Operations and Analytics Department'
    },
    'University of Oklahoma': {        /* Michael F. Price College of Business */
      /* Owner, 2026-09-17, of the pair the selftest had been reporting since
         a posting that morning: "Oklahoma: just have Supply Chain Management".
         Price College's own directory heads the area "Marketing and Supply
         Chain Management" (its page anchor is still #mscm), so this is the
         Haas case rather than the Yale one: the site names the group the
         shorter way because the owner says so, and the longer form is what
         the workbook and the archive may still carry. */
      'Marketing and Supply Chain Management': 'Supply Chain Management'
    },
    'Yale University': {               /* School of Management */
      'Operations': 'Operations Department',
      'Operations Management': 'Operations Department'
    }
  };

  /* ------------------------------------------------------------ departments

     Written as the BARE field name. The generic rules below already strip the
     wrapper words, so this table carries only what a rule cannot know:
     abbreviations, a typo, and a name whose fuller form is the one to keep. */
  var UNIT_ALIASES = {
    'Management Sciecne': 'Management Science',
    'Management Sciences': 'Management Science',
    'Technology and OM': 'Technology and Operations Management',
    'Technology and Operations': 'Technology and Operations Management',
    'BA, Information and Operations': 'Analytics, Information and Operations Management',
    'Analytics, Information, and Operations Management': 'Analytics, Information and Operations Management',
    'Operations and Info Systems': 'Operations and Information Systems',
    'Operations and IT Management': 'Operations and Information Technology Management',
    'University of Houston and DISC': 'Decision and Information Sciences',
    'DISC': 'Decision and Information Sciences',
    /* A NAMED department with its area appended — Baruch's box says "Loomba
       Department of Management, Operations Management", where the department
       is the Narendra Paul Loomba Department of Management and Operations
       Management is a group inside it. The wrapper rules cannot see this
       (the wrapper is in the MIDDLE), and the bare field name is Management. */
    'Loomba Department of Management, Operations Management': 'Management',
    'Management, Operations Management': 'Management',
    'SCM': 'Supply Chain Management',
    'Logistics and SCM': 'Logistics and Supply Chain Management',
    'Operations and SCM': 'Operations and Supply Chain Management',
    'Strategic Management and Operations': 'Strategic Management and Operations',
    'OR and Financial Engineering': 'Operations Research and Financial Engineering',
    'Supply Chain and Analytics': 'Supply Chain Management and Analytics',
    'Supply Chain/Operations Management': 'Supply Chain and Operations Management',
    'Operations Management Division, The School of Management and Economics': 'Operations Management',
    'MS and IS': 'Management Science and Information Systems',
    'TBS Education, Information, Operations and Management Sciences': 'Information, Operations and Management Sciences'
  };

  /* A department value that says nothing — the wrapper word on its own, left
     behind by a form that asked for "Department" and was answered literally.

     The last two are NAMES, and they still say nothing about which department
     a posting is in (owner, 2026-08-18): one is a corporate research lab the
     source directory listed in the department column, the other a research
     TOPIC somebody typed into it. Neither is a unit anyone can be a member of,
     and each was its own entry in the department filter. Written out in full
     because that is what makes them safe — nothing else can match them. */
  var EMPTY_UNITS = [
    'department', 'dept', 'area', 'group', 'division', 'unit', 'school', 'n a', 'na', 'none', 'tbd',
    'fujitsu smu urban computing and engineering unicen corp lab',
    'artificial intelligence ai and healthcare'
  ];

  /* Words that mark a name as naming a school rather than a department. Kept
     in step with _scraper/vocab.mjs, which splits the legacy single field. */
  var SCHOOL_WORDS = ['school', 'college', 'faculty', 'academy'];

  /* --------------------------------------------------------------- helpers */

  // Directory rendering revisits the same names thousands of times. Cache
  // these pure string results; bound the caches for long-lived form sessions.
  var foldedStrings = new Map(), institutionKeys = new Map();

  function fold(s) {
    var input = String(s == null ? '' : s);
    if (foldedStrings.has(input)) return foldedStrings.get(input);
    s = input.toLowerCase();
    if (s.normalize) s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    var result = s.replace(/[^a-z0-9]+/g, ' ').replace(/^ | $/g, '');
    if (foldedStrings.size >= 10000) foldedStrings.clear();
    foldedStrings.set(input, result);
    return result;
  }

  function clean(v) {
    return String(v == null ? '' : v)
      .replace(/\s+/g, ' ')
      .replace(/^[\s,;:./|\-–—]+|[\s,;:./|\-–—]+$/g, '');
  }

  function hasSchoolWord(v) {
    var f = ' ' + fold(v) + ' ';
    for (var i = 0; i < SCHOOL_WORDS.length; i++) {
      if (f.indexOf(' ' + SCHOOL_WORDS[i] + ' ') !== -1) return true;
    }
    return false;
  }

  /** Spelling a value is written in before anything is looked up: "&" is
      "and", "Dept." is "Department", and the odd stray abbreviation is spelt
      out. Nothing here changes WHICH place is named. */
  function spell(v) {
    return clean(String(v == null ? '' : v)
      .replace(/\s+&\s+/g, ' and ')   /* " & " joins names; "A&M" is one */
      /* THE FULL STOP IS PART OF THE ABBREVIATION, so the boundary goes
         BEFORE it. Written `\bDept\.?\b` the trailing \b matches straight
         after "Dept" — "t" to "." is a boundary — so `\.?` matched nothing
         and "Dept. of Operations Management" was spelt "Department. of
         Operations Management": the stray stop then stopped the
         "Department of X" wrapper rule firing, and the whole wrapper was
         published as the department's name. `Info` was the one written the
         right way round; the other three are now too. */
      .replace(/\bDept\b\.?/gi, 'Department')
      .replace(/\bInfo\b\.?/g, 'Information')
      .replace(/\bMgmt\b\.?/gi, 'Management')
      .replace(/\bOps\b\.?/gi, 'Operations')
      .replace(/\s+/g, ' '));
  }

  /** The trailing "(IEOR)"-style acronym a name carries for short. It is not
      part of the name and it is exactly what one poster writes and the next
      leaves out, so it goes. A parenthetical that is not an acronym — real
      words — is left alone. */
  function dropAcronym(v) {
    return clean(String(v).replace(/\s*\(([A-Z][A-Za-z0-9&./ -]{0,20})\)\s*$/, function (all, inner) {
      return /^[A-Z0-9&./ -]+$/.test(inner) ? '' : all;
    }));
  }

  /* "School of" is here BECAUSE this runs on the department field only
     (canonUnitCore, never canonSchool): Australian and New Zealand
     universities call their departments Schools, so UNSW's department box
     says "School of Information Systems and Technology Management" where an
     American one says "Department of …" and a British one says nothing. The
     wrapper is how a university happens to organise itself — the field name
     is what the site publishes, and the school it sits under is the
     neighbouring box already. */
  var LEADING_UNIT = /^(the\s+)?(department|dept|division|discipline|area|group|office|programme|program|school|faculty)\s+(of|for|in)\s+/i;
  var TRAILING_UNIT = /\s+(departments?|dept|divisions?|disciplines?|areas?|groups?|units?|programmes?|programs?)$/i;

  /** "Department of Operations Management", "Operations Management Area" and
      "The Operations Management group" are one department under three house
      styles, so the wrapper comes off and the field name is what is kept. It
      is applied repeatedly, because both ends can carry one. */
  function stripWrapper(v) {
    var s = clean(v), prev = null;
    while (s && s !== prev) {
      prev = s;
      s = clean(s.replace(LEADING_UNIT, ''));
      s = clean(s.replace(TRAILING_UNIT, ''));
      /* "The Department of X" is a wrapper; "The research group of Prof. X"
         is the name itself, so only a leading The before a NAME comes off. */
      s = clean(s.replace(/^The\s+(?=[A-Z0-9])/, ''));
    }
    return s;
  }

  /* fold(name) -> the name we publish, for every canonical name and alias. */
  function tableOf(list, aliases) {
    var by = Object.create(null), i;
    for (i = 0; i < list.length; i++) by[fold(list[i])] = list[i];
    for (var a in aliases) {
      if (Object.prototype.hasOwnProperty.call(aliases, a)) by[fold(a)] = aliases[a];
    }
    for (var k in aliases) {
      if (Object.prototype.hasOwnProperty.call(aliases, k)) by[fold(aliases[k])] = aliases[k];
    }
    return by;
  }

  var BY_INSTITUTION = tableOf([], INSTITUTION_ALIASES);
  var BY_SCOPED_SCHOOL = Object.create(null);
  /* Indexed BOTH ways: under the name as written, and under institutionKey —
     the "same university however it is written" identity. The directory lists
     one university under several names ("Massachusetts Institute of Technology"
     and "…(MIT)"), and a table entry that matched only one of them would
     silently apply to half a university's postings. */
  var SCOPED_KEYED = {};
  for (var uni in SCOPED_SCHOOL_ALIASES) {
    if (!Object.prototype.hasOwnProperty.call(SCOPED_SCHOOL_ALIASES, uni)) continue;
    var table = tableOf([], SCOPED_SCHOOL_ALIASES[uni]);
    BY_SCOPED_SCHOOL[fold(uni)] = table;
    SCOPED_KEYED[institutionKey(uni)] = table;
  }
  var BY_FUSED_INSTITUTION = Object.create(null);
  for (var fi in FUSED_INSTITUTIONS) {
    if (!Object.prototype.hasOwnProperty.call(FUSED_INSTITUTIONS, fi)) continue;
    BY_FUSED_INSTITUTION[fold(fi)] = FUSED_INSTITUTIONS[fi];
    BY_FUSED_INSTITUTION[fold(spell(fi))] = FUSED_INSTITUTIONS[fi];
  }

  var BY_UNIT_HOME = Object.create(null);
  for (var uh in UNIT_HOME) {
    if (!Object.prototype.hasOwnProperty.call(UNIT_HOME, uh)) continue;
    var homes = Object.create(null);
    for (var un in UNIT_HOME[uh]) {
      if (!Object.prototype.hasOwnProperty.call(UNIT_HOME[uh], un)) continue;
      homes[fold(un)] = UNIT_HOME[uh][un];
    }
    BY_UNIT_HOME[fold(uh)] = homes;
    BY_UNIT_HOME[institutionKey(uh)] = homes;
  }

  var BY_SCHOOL = tableOf(SCHOOL_LIST, SCHOOL_ALIASES);
  var BY_UNIT = tableOf([], UNIT_ALIASES);

  /* Each variant is indexed BOTH as written and as spell() would rewrite it,
     because " & " becomes " and " there and the two fold differently; the
     TARGET is indexed too, so canonicalising an already-canonical name
     returns it unchanged (idempotence, which the selftest pins).
     SCOPED_UNIT_NAMES is the flat set of published names, for isCanonicalUnit
     — a scoped name is canonical however the generic rule would read it. */
  var BY_SCOPED_UNIT = Object.create(null);
  var SCOPED_UNIT_KEYED = Object.create(null);
  var SCOPED_UNIT_NAMES = Object.create(null);
  for (var su in SCOPED_UNIT_ALIASES) {
    if (!Object.prototype.hasOwnProperty.call(SCOPED_UNIT_ALIASES, su)) continue;
    var utable = Object.create(null);
    var given = SCOPED_UNIT_ALIASES[su];
    for (var variant in given) {
      if (!Object.prototype.hasOwnProperty.call(given, variant)) continue;
      var target = given[variant];
      utable[fold(variant)] = target;
      utable[fold(spell(variant))] = target;
      utable[fold(target)] = target;
      utable[fold(spell(target))] = target;
      SCOPED_UNIT_NAMES[fold(target)] = target;
      SCOPED_UNIT_NAMES[fold(spell(target))] = target;
    }
    BY_SCOPED_UNIT[fold(su)] = utable;
    SCOPED_UNIT_KEYED[institutionKey(su)] = utable;
  }

  /* ------------------------------------------------------------- the canons */

  /** The one name this university is published under. */
  function canonInstitution(v) {
    var s = spell(v);
    if (!s) return '';
    return BY_INSTITUTION[fold(s)] || s;
  }

  // Display names can change without changing stored identities or permalinks.
  function displayInstitution(v) {
    return canonInstitution(v).replace(/^the\s+/i, '');
  }

  function displayUniversityText(value) {
    return String(value == null ? '' : value).replace(
      /(^|,\s*|\s[\u2014\u00b7]\s)The\s+(?=[^,;\u2014]*\b(?:University|College|Institute)\b)/g, '$1');
  }

  function candidateInstitution(row, names) {
    if (row.institution) return displayInstitution(row.institution);
    var parts = String(row.affiliation || '').split(/,\s*/);
    for (var start = 0; start < parts.length; start++) {
      var suffix = parts.slice(start).join(', ');
      var key = institutionKey(suffix);
      for (var i = 0; i < (names || []).length; i++) {
        if (institutionKey(names[i]) === key) return displayInstitution(names[i]);
      }
    }
    return displayInstitution(parts[parts.length - 1] || '');
  }

  function displayAffiliation(value, names) {
    var parts = String(value || '').split(/,\s*/);
    var university = candidateInstitution({ affiliation: value }, names);
    for (var start = 0; start < parts.length; start++) {
      if (institutionKey(parts.slice(start).join(', ')) === institutionKey(university)) {
        return parts.slice(0, start).concat([university]).join(', ');
      }
    }
    return String(value || '');
  }

  /**
   * The same university, however it is written — an identity for GROUPING,
   * never a name to publish.
   *
   * The Universities directory lists one university under several names:
   * "City University of Hong Kong (CityU)" beside "City University of Hong
   * Kong", "The University of Hong Kong (HKU)" beside "University of Hong Kong
   * (HKU)". The posting form offered each as its own university, with its own
   * schools, so half of a university's schools were invisible from the other
   * half of it.
   *
   * A trailing acronym and a leading "The" are exactly what one writer adds
   * and the next leaves out — the same two rules canonUnit and canonSchool
   * already apply — but they must not decide what the site PUBLISHES: a
   * posting's id and its permalink are built from its institution, and
   * "Baruch College, The City University of New York (CUNY)" is deliberately
   * published whole. So this is a separate function, used where names are
   * grouped (data/vocab.json, and the posting form reading it back).
   */
  function institutionKey(v) {
    var input = String(v == null ? '' : v);
    if (institutionKeys.has(input)) return institutionKeys.get(input);
    var s = dropAcronym(canonInstitution(v));
    var result = fold(s).replace(/^the /, '');
    if (institutionKeys.size >= 5000) institutionKeys.clear();
    institutionKeys.set(input, result);
    return result;
  }

  /* ------------------------------------------- the directory row's id

     The stable id a Universities-directory row is keyed on — and therefore
     the id a `directoryEdits/{rowId}` correction is filed under. It lives
     HERE, in the one dual-mode module both sides already load, because TWO
     writers must agree on it to the byte: the build
     (_scraper/directory-model.mjs, which stamps it onto every row of
     data/directory.json) and the posting form (assets/oa-uniinfo.js, which
     writes a poster's department-link correction against it). A browser copy
     that drifted by one character would file corrections against rows that
     do not exist, silently, for ever. */

  /** One address-part slug, matching the shape of the archive's own row ids
      ('aalto-university-school-of-business'): folded, hyphenated, bounded. */
  function slugPart(s) {
    return fold(String(s || '')).replace(/\s+/g, '-').slice(0, 60);
  }

  /** The directory row id for a (university, school, department). The
      UNIVERSITY part folds through institutionKey, so two spellings of one
      university key one row — exactly the join the vocabulary uses — while
      the school and department parts fold spelling only. Never empty: a
      university row with no school and no department is the university part
      alone. */
  function directoryRowKey(institution, school, unit) {
    // Full display names keep the established addresses of their corrections.
    var stableSchools = {
      'auburn university': { 'raymond j harbert college of business': 'Harbert College of Business' },
      'george mason university': { 'donald g costello college of business': 'Costello College of Business' },
      'iowa state university': { 'debbie and jerry ivy college of business': 'Ivy College of Business' }
    };
    var stable = stableSchools[institutionKey(institution || '')];
    var schoolPart = stable && stable[fold(school)] || school;
    var universityKey = institutionKey(institution || '');
    var unitPart = (universityKey === 'texas state university' || universityKey === 'university of northern iowa') &&
      fold(unit) === 'department of management' ? 'Management' : unit;
    // This broad HKU posting already has a reviewed map location and may have
    // saved corrections. Changing its school title must not change its address.
    if (universityKey === 'university of hong kong' && fold(school) === 'faculty of business and economics' &&
        fold(unit) === 'business analytics statistics operations management and information systems') schoolPart = 'HKU Business School';
    // Keep saved corrections attached after repairing these legacy labels.
    if (universityKey === 'air force institute of technology' && fold(unit) === 'department of operational sciences') unitPart = 'Air Force Headquarters';
    if (universityKey === 'carnegie mellon university' && fold(school) === 'heinz college of information systems and public policy' && fold(unit) === 'operations research') {
      schoolPart = 'Tepper School of Business'; unitPart = 'Heinz College';
    }
    if (universityKey === 'university of rochester' && fold(unit) === 'operations management and or economics of information systems') schoolPart = 'W. E. Simon Graduate School of Business Administration';
    var parts = [
      slugPart(institutionKey(institution || '')),
      slugPart(schoolPart),
      slugPart(unitPart),
    ];
    return parts.join('__').replace(/__+$/, '') || 'row';
  }

  /* ----------------------------------------- the name a university is SHOWN

     universities.html draws one card per university (rows grouped by
     institutionKey) and has to title it with one of the spellings its rows
     carry. That title is "the exact university name we refer to each
     university" (owner, 2026-10-01): the registration form's affiliation list
     offers exactly these names, and a member's affiliation is standardised to
     one of them. So the rule lives HERE, in the module both the page
     (assets/oa-directory.js) and the build (_scraper/directory-model.mjs,
     which publishes data/university-names.json) already load: two copies of
     it would let the list a member chooses from disagree with the card the
     same name opens, silently.

     The spelling most rows use; a tie goes to the longer (fuller) name; a tie
     on both goes to the first seen, so the answer cannot flap between runs
     over the same input. */
  function cardName(names) {
    var count = Object.create(null);
    var best = '';
    for (var i = 0; i < (names || []).length; i++) {
      var n = String(names[i] == null ? '' : names[i]).replace(/^the\s+/i, '');
      if (!n) continue;
      count[n] = (count[n] || 0) + 1;
      if (!best || count[n] > count[best] ||
          (count[n] === count[best] && n.length > best.length)) best = n;
    }
    return best;
  }

  /** The one name this school is published under. The university is optional
      and is consulted first, for the short forms that mean different schools
      at different universities. */
  function canonSchool(v, institution) {
    var s = spell(v);
    if (!s) return '';

    var scoped = institution
      ? (BY_SCOPED_SCHOOL[fold(canonInstitution(institution))]
         || SCOPED_KEYED[institutionKey(institution)])
      : null;

    /* BOTH tables are asked twice: as written, then with a leading "The"
       dropped. The bare retry used to reach only the global table, so a
       scoped entry missed the one spelling that carried it — "The Fox School
       of Business and Management" went on standing beside "Fox School of
       Business" in Temple's list with the alias sitting right there. */
    var bare = clean(s.replace(/^the\s+/i, ''));
    var hit = (scoped && (scoped[fold(s)] || scoped[fold(bare)]))
           || BY_SCHOOL[fold(s)]
           || BY_SCHOOL[fold(bare)];
    if (hit) return hit;

    return bare || s;
  }

  /** The one name this department is published under. The university is
      optional and is consulted FIRST, for the six schools that name their own
      unit in a way the generic wrapper rule would take away. */
  function canonUnit(v, institution) {
    var s = spell(v);
    if (!s) return '';

    if (institution) {
      var scoped = BY_SCOPED_UNIT[fold(canonInstitution(institution))]
                || SCOPED_UNIT_KEYED[institutionKey(institution)];
      /* Asked three ways, because the same unit reaches us wearing its own
         wrapper: as written ("Operations Management Group"), as spell()
         rewrites it, and as the GENERIC rule would leave it ("Operations
         Management") — which is the form the table is written in, since
         listing every wrapper a source might use is exactly the losing game
         the bare-name rule exists to avoid.

         Terminal: the curated name is returned as written, never put back
         through the wrapper rule that would undo it. */
      if (scoped) {
        var pinned = scoped[fold(v)] || scoped[fold(s)] || scoped[fold(canonUnitCore(s))];
        if (pinned) return pinned;
      }
    }

    var hit = BY_UNIT[fold(s)];
    if (hit) return canonUnitCore(hit);

    return canonUnitCore(s);
  }

  /** The wrapper-free field name, alias table consulted again once the
      wrapper is off ("Department of Operations and Info Systems" reaches
      "Operations and Info Systems" only after stripping).

      Stripped REPEATEDLY, because each pass can uncover the other's work:
      "Engineering Management, Information, and Systems Department (EMIS)"
      ends in the acronym, so the wrapper is not last until the acronym has
      gone. One pass left it canonicalising to something that was not itself
      canonical — which is exactly what "safe to run twice" must not mean. */
  function canonUnitCore(v) {
    var s = clean(v), prev = null;
    while (s && s !== prev) { prev = s; s = dropAcronym(stripWrapper(s)); }
    if (!s || EMPTY_UNITS.indexOf(fold(s)) !== -1) return '';
    var hit = BY_UNIT[fold(s)];
    if (hit && fold(hit) !== fold(s)) return canonUnitCore(hit);
    return hit || s;
  }

  /* ------------------------------------------------ a school naming both

     Some values name the school AND the department in one string, because the
     form that collected them had one box: "Kelley School of Business -
     Operations and Decision Technologies", "Naveen Jindal School of
     Management/Healthcare Management Area", "Department of Information and
     Operations Management (INFO) at Mays Business School". They are split so
     the department reaches the department field instead of inventing a school
     nobody else posts under.

     Only these separators, and only when exactly one side names a school:
     "Institut Mines-Télécom Business School" and "Bayes Business School,
     Faculty of Management" must both survive untouched.                      */
  var SEPARATORS = [' - ', ' – ', ' — ', ' / ', '/', ': ', ', ', '-'];

  var BY_FUSED = Object.create(null);
  for (var fk in FUSED_SCHOOLS) {
    if (Object.prototype.hasOwnProperty.call(FUSED_SCHOOLS, fk)) BY_FUSED[fold(fk)] = FUSED_SCHOOLS[fk];
  }

  function splitFused(school) {
    var s = clean(school);
    if (!s) return { school: '', unit: '' };

    var fused = BY_FUSED[fold(s)];
    if (fused) return { school: fused.school, unit: fused.unit };

    /* "<department> at <school>" — the school is the tail; and its mirror,
       "<school> at <the university>", where the tail merely repeats the
       university field and is dropped rather than published twice. */
    var at = s.split(/\s+at\s+the\s+|\s+at\s+/i);
    if (at.length === 2) {
      if (hasSchoolWord(at[1]) && !hasSchoolWord(at[0])) return { school: clean(at[1]), unit: clean(at[0]) };
      if (hasSchoolWord(at[0]) && !hasSchoolWord(at[1])) return { school: clean(at[0]), unit: '' };
    }

    for (var i = 0; i < SEPARATORS.length; i++) {
      var at2 = s.indexOf(SEPARATORS[i]);
      if (at2 <= 0) continue;
      var head = clean(s.slice(0, at2));
      var tail = clean(s.slice(at2 + SEPARATORS[i].length));
      if (!head || !tail) continue;
      if (hasSchoolWord(head) && !hasSchoolWord(tail)) return { school: head, unit: tail };
    }
    return { school: s, unit: '' };
  }

  /* -------------------------------------------- a university naming all three

     The oldest rows in the archive came from a sheet with ONE column, so the
     university, the school and the department are packed into it:

       "University of Pennsylvania (The Wharton School), Operations and
        Information Management (OPIM) Department"

     Split into the three fields the form now asks for, they merge with every
     modern posting from the same place instead of standing alone in the
     filters. Applied ONLY to a row that has no school and no department of
     its own, so a row that already filled them in is never disturbed.

     The classification is deliberately timid, because a comma is also part of
     a university's own name: a segment naming a university stays with the
     university ("Baruch College, The City University of New York"), and a
     trailing segment becomes a department only when it either carries a
     wrapper word or is long enough to be a name rather than a campus —
     "University of California, Berkeley" and "The Chinese University of Hong
     Kong, Shenzhen" must survive untouched.                                  */
  var UNIVERSITY_WORDS = /universit|hochschule|\bpolytechnic\b|institute of technology/i;
  var UNIT_WORD = /\b(department|dept|division|area|group|centre|center|institute|chair|programme|program|discipline|laboratory|lab)\b/i;

  /** Commas OUTSIDE parentheses, so "(UCSD, Rady School of Management)" is one
      segment rather than two. */
  function segments(v) {
    var out = [], depth = 0, cur = '';
    for (var i = 0; i < v.length; i++) {
      var ch = v.charAt(i);
      if (ch === '(') depth++;
      if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
      cur += ch;
    }
    out.push(cur);
    return out.map(clean).filter(Boolean);
  }

  function words(v) { return fold(v).split(' ').filter(Boolean).length; }

  /** The school hiding in a university's parenthetical: "(UCLA, Anderson
      School of Management)" -> "Anderson School of Management". An acronym —
      "(CUNY)", "(CASE)" — names nothing and is left where it is. */
  function schoolInParens(seg) {
    var m = /^(.*?)\s*\(([^)]*)\)\s*(.*)$/.exec(seg);
    if (!m) return null;
    var inner = clean(m[2]);
    if (!hasSchoolWord(inner)) return null;
    var pick = segments(inner).filter(hasSchoolWord).pop();
    if (!pick) return null;
    /* Text after the bracket is the department, in the shape the sheet used
       without a comma: "Penn State University (Smeal College of Business)
       Supply Chain and Information Systems Department". */
    return { rest: clean(m[1]), school: pick, tail: clean(m[3]) };
  }

  function splitLegacyInstitution(value) {
    var whole = clean(value);
    if (!whole) return { institution: '', school: '', unit: '' };

    var segs = segments(whole);
    var inst = [], school = '', units = [];

    for (var i = 0; i < segs.length; i++) {
      var seg = segs[i];

      /* A school parenthesised inside the university's own segment:
         "Los Angeles (UCLA, Anderson School of Management)" is the campus
         AND the school, so the school is lifted out and the campus stays. */
      var paren = schoolInParens(seg);
      var lifted = false;
      if (paren && !school) {
        school = paren.school;
        seg = paren.rest;
        lifted = true;
        if (paren.tail) units.push(paren.tail);
      }

      if (!seg) continue;

      /* Everything after the school is the department — a department name
         carries commas of its own ("Supply Chain, Operations Management and
         Business Statistics"), so once the tail begins it does not end. The
         segment the school was just lifted OUT of is not the tail: what is
         left of it is still the university ("Los Angeles"). */
      if ((school && !lifted) || (units.length && !lifted)) { units.push(seg); continue; }

      if (i === 0 || lifted || UNIVERSITY_WORDS.test(seg)) { inst.push(seg); continue; }
      if (hasSchoolWord(seg)) { school = seg; continue; }
      if (UNIT_WORD.test(seg) || words(seg) >= 3) { units.push(seg); continue; }

      /* A short tail after a UNIVERSITY is its campus ("…Hong Kong,
         Shenzhen"); after anything else it is the field the post is in
         ("Indian School of Business (ISB), Operations"). */
      if (UNIVERSITY_WORDS.test(inst.join(' '))) inst.push(seg);
      else units.push(seg);
    }

    return {
      institution: clean(inst.join(', ')),
      school: clean(school),
      unit: clean(units.join(', '))
    };
  }

  /**
   * The whole posting's names at once — the only entry point an ingest needs.
   *
   * A department fused into the school field is moved across (and joined to
   * whatever the department field already said, longer form kept), then each
   * of the three is canonicalised. Pure, and safe to run twice.
   */
  function canonPlace(place) {
    var p = place || {};
    var given = { institution: clean(p.institution), school: clean(p.school), unit: clean(p.unit) };
    if (given.institution && !given.school && !given.unit) given = splitLegacyInstitution(given.institution);
    return assemble(given, splitFused(spell(given.school)));
  }

  /**
   * The same, for three names that are ALREADY in three fields — a posting
   * form's boxes, the Universities directory's columns.
   *
   * TWO THINGS canonPlace() does that a set of columns must not have done to
   * it, because both are guesses about a value that names more than one thing
   * and a form with three boxes has already said which is which:
   *
   *   - the LEGACY INSTITUTION split. "University of California, Los Angeles
   *     (UCLA)" typed into the University box, with the others still empty,
   *     was read as a university and a department and posted under "University
   *     of California" with a department called "Los Angeles". Berkeley, one
   *     word shorter, was left alone.
   *   - the SEPARATOR split of the school box. Across every name in the data
   *     it fires three times and is wrong twice: Rutgers' "School of
   *     Business-Camden" (a campus, and a separately accredited school) and
   *     Clemson's "College of Engineering, Computing and Applied Sciences" (a
   *     comma inside one college's name) both lost their tail to an invented
   *     department. The CURATED pairs are kept — a name somebody has written
   *     down as naming both really does name both.
   */
  function canonColumns(place) {
    var p = place || {};
    var given = { institution: clean(p.institution), school: clean(p.school), unit: clean(p.unit) };
    var known = BY_FUSED[fold(spell(given.school))];
    return assemble(given, known || { school: given.school, unit: '' });
  }

  /** The three names canonicalised, with whatever the school field gave up. */
  function assemble(given, fused) {
    /* the university's box naming a school too — split before anything reads
       either, so the school lands in the school field and the name the
       posting publishes under is the university's own */
    var split = BY_FUSED_INSTITUTION[fold(spell(given.institution))];
    var institution = canonInstitution(split ? split.institution : given.institution);
    var school = canonSchool(fused.school || (split ? split.school : ''), institution);

    var unit = canonUnit(given.unit || (split && split.unit) || '', institution);
    // Legacy archive put Heinz College in Tepper's department field.
    // Heinz's own Operations Research roster establishes the actual home.
    if (institutionKey(institution) === 'carnegie mellon university' &&
        fold(school) === 'tepper school of business' && fold(unit) === 'heinz college') {
      school = 'Heinz College of Information Systems and Public Policy';
      unit = 'Operations Research';
    }
    var moved = canonUnit(fused.unit, institution);
    if (moved && !unit) unit = moved;
    else if (moved && unit && fold(moved) !== fold(unit)) {
      /* Both say something, and they are usually two halves of one name that
         a stray separator cut in two ("McCombs School of Business:
         Information" + "Risk, and Operations Management"). One inside the
         other is a repetition — keep the fuller; otherwise rejoin them. */
      if (fold(unit).indexOf(fold(moved)) !== -1) { /* unit already says it */ }
      else if (fold(moved).indexOf(fold(unit)) !== -1) unit = moved;
      else unit = canonUnit(moved + ', ' + unit, institution);
    }

    /* THE SCHOOL TYPED INTO THE DEPARTMENT BOX. The mirror of the fused
       school field above, and just as common from a three-box form: nothing
       in the School field and "Freeman School of Business" in the Department
       one. Left alone, the posting publishes with no school and a department
       that is a school, which is a second spelling of a place the site
       already lists — and the selftest's "every Tulane posting names one
       school, and one department" guard then goes red on live data and stops
       the whole publish, which is how one mistyped posting held up every
       other one.

       CURATED, NEVER GUESSED, exactly like the UNIT_HOME fill below: the
       value must be a name the school table itself knows (SCHOOL_LIST or an
       alias), so a real department is never promoted for merely carrying a
       school-ish word. A row that named BOTH is untouched — the department
       field is only emptied because what it held was not one. */
    if (!school && unit && BY_SCHOOL[fold(spell(unit))]) {
      school = canonSchool(unit, institution);
      unit = '';
    }

    /* the school the row never named — curated, never guessed, and never over
       a school the row DID name */
    if (!school && unit) {
      var homes = BY_UNIT_HOME[fold(institution)] || BY_UNIT_HOME[institutionKey(institution)];
      if (homes && homes[fold(unit)]) school = canonSchool(homes[fold(unit)], institution);
    }

    /* THE SCHOOL THAT REPEATS THE UNIVERSITY IS NO SCHOOL (owner, 2026-09-02).
       The posting form asks for a school on every new posting, and a place
       with no separate school — INSEAD, IE Business School — is told to
       repeat the institution's name there. That name must not publish twice
       ("INSEAD — INSEAD, Decision Sciences"), so it is dropped HERE, the
       last word of every canon path: the form's own preview, the review
       card, the build, the sheet ingest and the directory all read one rule.
       LAST on purpose — the curated fill above can put back a school that is
       the university's own name (ETH Zurich's seed row), and a fold that ran
       before it would be undone; run after, a second pass changes nothing. */
    if (schoolRepeatsInstitution(school, institution)) school = '';

    return { institution: institution, school: school, unit: unit };
  }

  /** True when the school is the institution's own name said again — a
      LITERAL repeat (case, accents and punctuation folded, a leading "The"
      and a trailing acronym set aside), never the alias-aware
      institutionKey: that reads "ESSEC Business School" as ESSEC itself,
      and a university's school of the same family name is a real school. */
  function schoolRepeatsInstitution(school, institution) {
    var s = fold(dropAcronym(clean(school))).replace(/^the /, '');
    var u = fold(dropAcronym(clean(institution))).replace(/^the /, '');
    return !!s && !!u && s === u;
  }

  /** True when the value is already the name we publish. */
  function isCanonicalSchool(v) { return !!v && canonSchool(v) === v; }
  function isCanonicalUnit(v) {
    if (!v) return false;
    if (SCOPED_UNIT_NAMES[fold(v)] === v) return true;
    return canonUnit(v) === v;
  }

  /* ------------------------------------ is this the SAME name, probably?

     ONE definition of "these two names are probably one place", because it
     already existed twice in spirit: the selftest's duplicate sweep compared
     the DISTINCTIVE words of two names as a set (that is what caught "Olin
     Business School" beside "Olin School of Business", which contain neither
     one another), and the posting form needed exactly the same judgement to
     warn a poster that the "new" department they are about to add is a slight
     respelling of one the site already lists. Two copies of that rule would
     drift, so both read this one.

     TWO STRICTNESSES, deliberately. The STRICT comparison — substring either
     way, or identical distinctive-word sets — is what the selftest holds the
     built vocabulary to: a pair it flags fails the build, so it must never
     fire on two names that are genuinely different places. The FUZZY tier
     adds singular/plural, a one-letter slip in a long word, and one name's
     distinctive words being contained in the other's — right for a
     "did you mean" SUGGESTION the poster is free to wave away, and far too
     eager for a build-failing assertion ("Management" is contained in
     "Operations Management", and only the owner can say whether those are one
     group or two). */

  var GENERIC_NAME_WORDS = ['the', 'school', 'college', 'faculty', 'of', 'business', 'at',
    'and', 'graduate', 'department', 'administration', 'studies', 'institute', 'for',
    'area', 'group'];

  /** The words that make a name ITSELF — generic ones dropped, and, when the
      university is known, its own words and initials too ("UCD" and
      "Business" must not keep two spellings of one Smurfit apart). Sorted, so
      two orderings of one name compare equal. */
  function distinctiveWords(name, university) {
    var own = Object.create(null);
    var initials = '';
    if (university) {
      var uw = fold(university).split(' ');
      for (var i = 0; i < uw.length; i++) {
        if (!uw[i]) continue;
        own[uw[i]] = true;
        initials += uw[i].charAt(0);
      }
    }
    var out = [];
    var words = fold(name).split(' ');
    for (var j = 0; j < words.length; j++) {
      var w = words[j];
      if (!w || own[w] || w === initials) continue;
      if (GENERIC_NAME_WORDS.indexOf(w) !== -1) continue;
      out.push(w);
    }
    return out.sort();
  }

  /** One edit apart — a substitution, or one letter inserted/dropped. */
  function oneSlipApart(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    var i = 0, j = 0, slips = 0;
    while (i < a.length && j < b.length) {
      if (a.charAt(i) === b.charAt(j)) { i++; j++; continue; }
      if (++slips > 1) return false;
      if (a.length === b.length) { i++; j++; }
      else if (a.length > b.length) i++;
      else j++;
    }
    return slips + (a.length - i) + (b.length - j) <= 1;
  }

  /** The same word, near enough for a suggestion: equal, a plural of the
      other, or — long words only, so "arts"/"acts" never match — one slip
      apart ("managment" is "management"). */
  function sameWord(a, b) {
    if (a === b) return true;
    if (a.length > 3 && a === b + 's') return true;
    if (b.length > 3 && b === a + 's') return true;
    if (a.length < 5 || b.length < 5) return false;
    return oneSlipApart(a, b);
  }

  /**
   * Are these two names probably ONE name written twice?
   *
   *   opts.university   context: that university's own words are not
   *                     distinctive within its own lists
   *   opts.fuzzy        add the suggestion-grade tolerances (see above)
   */
  function similarNames(a, b, opts) {
    opts = opts || {};
    var fa = fold(a), fb = fold(b);
    if (!fa || !fb) return false;
    if (fa === fb) return true;
    /* CONTAINED AS WHOLE WORDS, never as letters inside one. The check is here
       to find "Haas" inside "Walter A. Haas School of Business" — a name
       within a name. Compared as raw text it also found "IS" inside
       "Decision", so the sweep called "IS" and "Learning, Optimization, and
       Decision Analytics" one department written twice, the posting form
       would have offered that as a "did you mean", and (because the sweep
       fails a build) it stopped the site publishing. fold() leaves single
       spaces between words, so padding both ends is the whole test — the same
       idiom hasSchoolWord uses. */
    if ((' ' + fa + ' ').indexOf(' ' + fb + ' ') !== -1
      || (' ' + fb + ' ').indexOf(' ' + fa + ' ') !== -1) return true;

    var da = distinctiveWords(a, opts.university);
    var db = distinctiveWords(b, opts.university);
    if (da.length && da.join(' ') === db.join(' ')) return true;
    if (!opts.fuzzy || !da.length || !db.length) return false;

    /* every word of the SMALLER name has a near-enough partner in the larger
       one, each partner spent once — which covers a typo, a plural, and a
       name that is the other plus a few extra words */
    var small = da.length <= db.length ? da : db;
    var large = (da.length <= db.length ? db : da).slice();
    for (var i = 0; i < small.length; i++) {
      var hit = -1;
      for (var j = 0; j < large.length; j++) {
        if (large[j] !== null && sameWord(small[i], large[j])) { hit = j; break; }
      }
      if (hit === -1) return false;
      large[hit] = null;
    }
    return true;
  }

  /** The names in `list` a poster typing `name` probably means — the picker's
      "did you mean" row. Fuzzy by construction (it is a suggestion), capped,
      and never the name itself. */
  function findSimilar(name, list, opts) {
    opts = opts || {};
    var max = opts.max || 3;
    var out = [];
    var fn = fold(name);
    if (!fn) return out;
    for (var i = 0; i < (list || []).length && out.length < max; i++) {
      var v = list[i];
      if (!v || fold(v) === fn) continue;
      if (similarNames(name, v, { university: opts.university, fuzzy: true })) out.push(v);
    }
    return out;
  }

  /* ----------------------------------------- what KIND of institution it is

     The browser twin of `typeFromNames` in _scraper/jobmarket-sheet.mjs — the
     selftest pins the two against each other over one fixture list, so the
     form's suggestion and the pipeline's derivation cannot drift. The names
     STATE the answer ("Rutgers Business School", "Clarkson University");
     where they state neither ("INSEAD"), the answer is empty and the field is
     left for the poster — evidence, never a guess. */

  var TYPE_BUSINESS_SCHOOL =
    /business school|school of business|college of business|business college|school of management|management school|graduate school of business|school of commerce|business administration/;
  /* THE BARE WORD IS EVIDENCE ENOUGH (owner, 2026-08-23), and the pipeline's
     twin has said so since. Without it this form answered differently from
     `typeFromNames` for 36 of the 577 served postings — "Faculty of Business"
     at Hong Kong Polytechnic, "Economics and Business" at KU Leuven,
     "Business Analytics" at St John Fisher — so the box the poster was shown
     named one thing and the row the build published named another.
     Word-bounded, so "agribusiness" is not it. */
  var TYPE_BUSINESS_WORD = /\bbusiness\b/;
  var TYPE_UNIVERSITY = /universit|college|institute|polytechnic|\bacademy\b|\bschool\b/;

  function typeGuess(institution, school, unit) {
    var inst = clean(institution).slice(0, 300);
    var all = [inst, clean(school).slice(0, 300), clean(unit).slice(0, 300)]
      .join(' · ').toLowerCase();
    if (TYPE_BUSINESS_SCHOOL.test(all) || TYPE_BUSINESS_WORD.test(all)) return 'Business School';
    // only the EMPLOYER's own name answers "what kind of institution is this?"
    return TYPE_UNIVERSITY.test(inst.toLowerCase()) ? 'University' : '';
  }

  /* --------------------------- corrections approved from the review queue

     A signed-in poster can suggest that a name the site publishes is wrong
     ("Suggest a correction" on post-a-job.html -> Firestore `nameFixes`); the
     maintainer approves or rejects it on admin-area.html; the data build
     writes the approved ones into data/name-fixes.json and applies them —
     through THESE two functions — to every posting and to the form's own
     vocabulary. The browser applies the same file to the picker's preview, so
     what a poster reads back is what the build will publish.

     AN OVERLAY, NEVER A SECOND CANON. canon() stays the single spelling
     authority; a fix is applied AFTER it, and normalizeFixes() puts every
     TARGET through canon() first — so a fixed row is still canonical under
     the built-in rules and the selftest's "every posting names its place the
     one way" guard stays green whether or not it has heard of the fix. A fix
     that has earned its keep is promoted into the alias tables above (which
     also reach the frozen archives via --heal-names); until then the overlay
     keeps the live data right without a deploy. */

  /** The identity a fix matches a stored value on. */
  function fixKey(v) { return fold(spell(v)); }

  /**
   * Validate and canonicalise raw fix documents into the entries fixPlace()
   * applies: `{ kind, from, to, institution? }`. Drops junk (unknown kind,
   * empty names, a fix that renames a name to itself), canonicalises every
   * TARGET so a fixed row stays canonical, resolves chains (A->B, B->C
   * becomes A->C) and drops cycles, and deduplicates on (kind, scope, from) —
   * first entry wins, so the build's read order decides a genuine conflict
   * deterministically.
   */
  function normalizeFixes(list) {
    var out = [];
    var seen = Object.create(null);
    var i, f;
    for (i = 0; i < (list || []).length && out.length < 500; i++) {
      f = list[i] || {};
      var kind = f.kind === 'institution' || f.kind === 'school' || f.kind === 'unit'
        ? f.kind : '';
      var from = clean(f.from).slice(0, 200);
      var inst = kind === 'institution' ? '' : canonInstitution(clean(f.institution).slice(0, 200));
      if (!kind || !from) continue;

      var to = '';
      if (kind === 'institution') to = canonInstitution(clean(f.to).slice(0, 200));
      else if (kind === 'school') to = canonSchool(clean(f.to).slice(0, 200), inst);
      else to = canonUnit(clean(f.to).slice(0, 200), inst);
      if (!to || fixKey(from) === fixKey(to)) continue;

      var key = kind + '|' + (inst ? institutionKey(inst) : '') + '|' + fixKey(from);
      if (seen[key]) continue;
      seen[key] = true;

      var entry = { kind: kind, from: from, to: to };
      if (inst) entry.institution = inst;
      out.push(entry);
    }

    /* chains resolve, cycles drop: a target that is itself another fix's
       `from` (same kind, compatible scope) follows through, and an entry
       still moving after five hops is circular and cannot be honoured */
    var kept = [];
    for (i = 0; i < out.length; i++) {
      f = out[i];
      var to2 = f.to, hops = 0, moved = true;
      while (moved && hops < 5) {
        moved = false;
        for (var j = 0; j < out.length; j++) {
          var o = out[j];
          if (o === f || o.kind !== f.kind) continue;
          if ((o.institution || '') && (f.institution || '')
              && institutionKey(o.institution) !== institutionKey(f.institution)) continue;
          if (fixKey(to2) === fixKey(o.from)) { to2 = o.to; moved = true; hops++; break; }
        }
      }
      if (moved || fixKey(f.from) === fixKey(to2)) continue;
      kept.push(f.to === to2 ? f : (f.institution
        ? { kind: f.kind, from: f.from, to: to2, institution: f.institution }
        : { kind: f.kind, from: f.from, to: to2 }));
    }
    return kept;
  }

  /** One field of a place, taken to its fixed point under the fixes that
      apply to it. Bounded, so a cycle that survived normalizeFixes (two
      half-overlapping scopes, say) can never hang a build. */
  function applyFixes(value, kind, instKey, fixes) {
    var v = value, prev = null, n = 0;
    while (v && v !== prev && n++ < 6) {
      prev = v;
      for (var i = 0; i < fixes.length; i++) {
        var f = fixes[i];
        if (f.kind !== kind) continue;
        if (f.institution && institutionKey(f.institution) !== instKey) continue;
        if (fixKey(v) === fixKey(f.from)) { v = f.to; break; }
      }
    }
    return v;
  }

  /**
   * A place with the approved corrections applied — AFTER canon(), which is
   * where every caller runs it. Pure and idempotent (normalizeFixes made the
   * targets canonical and un-chained). The institution is fixed FIRST, so a
   * school or department fix scoped to the corrected university still reaches
   * a row that carried the old spelling.
   */
  function fixPlace(place, fixes) {
    var p = place || {};
    if (!fixes || !fixes.length) return p;
    var institution = applyFixes(clean(p.institution), 'institution', '', fixes);
    var key = institutionKey(institution);
    return {
      institution: institution,
      school: applyFixes(clean(p.school), 'school', key, fixes),
      unit: applyFixes(clean(p.unit), 'unit', key, fixes),
    };
  }

  /**
   * WHAT A FREE-TEXT NAME COULD REASONABLY MEAN: the words as typed, plus the
   * university, school and department names this module publishes for them.
   * Deduplicated, empties dropped, and never folded -- the caller folds with
   * its own fold, and the two folds are pinned equal.
   *
   * It is ONE definition because two searches on this site must agree. The
   * alert matcher had it and `assets/oa-list.js` did not, so a reader typing
   * "UC Berkeley", "Penn State" or "Imperial Business School" into the jobs
   * page's University box found NOTHING while an alert holding the same words
   * matched and was e-mailed -- 31 spellings apart, measured over the served
   * postings. "What I see on the site" and "what I am e-mailed" cannot mean
   * different things, which this file already says of the fold and the
   * acronym rule; this is the leg that had only one implementation.
   */
  function nameNeedles(text) {
    var out = [];
    var tries = [text, canonInstitution(text), canonSchool(text), canonUnit(text)];
    for (var i = 0; i < tries.length; i++) {
      var v = String(tries[i] == null ? '' : tries[i]).trim();
      if (v && out.indexOf(v) === -1) out.push(v);
    }
    return out;
  }

  // Owner-selected directory exclusions, 2026-10-26. Historical adverts and audit evidence remain.
  var OWNER_DIRECTORY_EXCLUSIONS = [
    {
      "reviewId": "faculty-0093",
      "institutions": [
        "Chatham University"
      ]
    },
    {
      "reviewId": "faculty-0143",
      "institutions": [
        "École des Hautes Études Commerciales de Paris (HEC Paris)",
        "HEC Paris"
      ],
      "departments": [
        "Artificial Intelligence",
        "AI"
      ]
    },
    {
      "reviewId": "faculty-0157",
      "institutions": [
        "FLAME University"
      ],
      "departments": [
        "Department of Operations & Analytics",
        "BA",
        "OM"
      ]
    },
    {
      "reviewId": "faculty-0170",
      "institutions": [
        "Georgia Military College"
      ],
      "departments": [
        "Mathematics, Technology and Business — Supply Chain and Logistics",
        "Supply Chain and Logistics Systems"
      ]
    },
    {
      "reviewId": "faculty-0177",
      "institutions": [
        "Goldey-Beacom College"
      ],
      "departments": [
        "Business Analytics",
        "BA"
      ]
    },
    {
      "reviewId": "faculty-0179",
      "institutions": [
        "Hainan Bielefeld University of Applied Sciences",
        "hainan-bielefeld-university-of-applied-sciences"
      ],
      "departments": [
        "Production and Operations Management"
      ]
    },
    {
      "reviewId": "faculty-0182",
      "institutions": [
        "Harris-Stowe State University",
        "harris-stowe-state-university"
      ],
      "departments": [
        "Department of Information Science and Computer Technology",
        "Management Information Systems"
      ]
    },
    {
      "reviewId": "faculty-0193",
      "institutions": [
        "Howard University"
      ],
      "departments": [
        "Open disciplinary focus",
        "open disciplinary focus"
      ]
    },
    {
      "reviewId": "faculty-0227",
      "institutions": [
        "Lake Erie College"
      ]
    },
    {
      "reviewId": "faculty-0233",
      "institutions": [
        "Lenoir-Rhyne University"
      ]
    },
    {
      "reviewId": "faculty-0235",
      "institutions": [
        "Lone Star College System"
      ]
    },
    {
      "reviewId": "faculty-0302",
      "institutions": [
        "Park University",
        "park-university"
      ],
      "departments": [
        "Robert W. Plaster Division of Business Administration and Management",
        "SCM, Analytics",
        "Stat, Analytics and SCM",
        "Information Systems and Business Analytics"
      ]
    },
    {
      "reviewId": "faculty-0333",
      "institutions": [
        "Quincy University",
        "quincy-university"
      ],
      "departments": [
        "Business Analytics"
      ]
    },
    {
      "reviewId": "faculty-0341",
      "institutions": [
        "Rutgers, The State University of New Jersey",
        "Rutgers University"
      ],
      "departments": [
        "Artificial Intelligence, Machine Learning, Data Science and Statistics",
        "AI/ML/DS/Stats"
      ]
    },
    {
      "reviewId": "faculty-0392",
      "institutions": [
        "Taejae University"
      ],
      "departments": [
        "Business Innovation Program",
        "Business Innovation"
      ]
    },
    {
      "reviewId": "faculty-0511",
      "schools": ["Institute of Artificial Intelligence and Brain Sciences"],
      "institutions": [
        "University of Macau",
        "university-of-macau"
      ],
      "departments": [
        "Data Science"
      ]
    },
    {
      "reviewId": "faculty-0586",
      "schools": ["Waikato Management School — Shandong University–University of Waikato International Business School", "Business School"],
      "institutions": [
        "University of Waikato",
        "university-of-waikato"
      ],
      "departments": [
        "Supply Chain Management"
      ]
    },
    {
      "reviewId": "faculty-0628",
      "institutions": [
        "Wingate University"
      ],
      "departments": [
        "Data Analytics and Business Statistics",
        "DA/BA./Business Stat"
      ]
    }
  ];
  var OWNER_DIRECTORY_EXCLUSION_KEYS = OWNER_DIRECTORY_EXCLUSIONS.map(function(rule) {
    return { institutions: rule.institutions.map(institutionKey), schools: rule.schools && rule.schools.map(function(school) { return fold(canonSchool(school, rule.institutions[0])); }), departments: rule.departments && rule.departments.map(function(unit) { return fold(canonUnit(unit, rule.institutions[0])); }) };
  });

  return {
    INSTITUTION_ALIASES: INSTITUTION_ALIASES,
    SCHOOL_LIST: SCHOOL_LIST,
    SCHOOL_ALIASES: SCHOOL_ALIASES,
    SCOPED_SCHOOL_ALIASES: SCOPED_SCHOOL_ALIASES,
    UNIT_ALIASES: UNIT_ALIASES,
    SCOPED_UNIT_ALIASES: SCOPED_UNIT_ALIASES,
    FUSED_INSTITUTIONS: FUSED_INSTITUTIONS,
    // Owner's directory scope correction, 2026-10-23. Historical jobs remain
    // intact; future rebuilds and live directory overlays share this exclusion.
    directoryExcluded: function(place) {
      var key = institutionKey(place.institution || place.name), unit = fold(canonUnit(place.department || place.unit, place.institution || place.name)), school = fold(canonSchool(place.school, place.institution || place.name));
      if (OWNER_DIRECTORY_EXCLUSION_KEYS.some(function(rule) {
        return rule.institutions.indexOf(key) !== -1 && (!rule.schools || rule.schools.indexOf(school) !== -1) && (!rule.departments || rule.departments.indexOf(unit) !== -1);
      })) return true;
      if (institutionKey(place.institution) === institutionKey('University of Michigan') &&
          fold(place.school) === fold('Stephen M. Ross School of Business') &&
          fold(place.department || place.unit) === fold('Interdisciplinary Position (Management and Organizations, Strategy and Technology and Operations)')) return true;
      return institutionKey(place.institution) === institutionKey('University of Illinois at Urbana-Champaign') &&
        fold(place.school) === fold('School of Labor and Employment Relations');
    },
    UNIT_HOME: UNIT_HOME,
    fold: fold,
    canonInstitution: canonInstitution,
    displayInstitution: displayInstitution,
    displayUniversityText: displayUniversityText,
    candidateInstitution: candidateInstitution,
    displayAffiliation: displayAffiliation,
    institutionKey: institutionKey,
    schoolRepeatsInstitution: schoolRepeatsInstitution,
    slugPart: slugPart,
    directoryRowKey: directoryRowKey,
    cardName: cardName,
    canonSchool: canonSchool,
    canonUnit: canonUnit,
    nameNeedles: nameNeedles,
    canonPlace: canonPlace,
    canonColumns: canonColumns,
    splitFused: splitFused,
    splitLegacyInstitution: splitLegacyInstitution,
    isCanonicalSchool: isCanonicalSchool,
    isCanonicalUnit: isCanonicalUnit,
    distinctiveWords: distinctiveWords,
    similarNames: similarNames,
    findSimilar: findSimilar,
    typeGuess: typeGuess,
    normalizeFixes: normalizeFixes,
    fixPlace: fixPlace
  };
}));
