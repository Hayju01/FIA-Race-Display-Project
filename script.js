// F1 / F2 Race Display
(() => {
  function start() {
    const byId = id => document.getElementById(id);
    const settings = { drivers: 5, delay: 30, autoReconnect: true, incidentAlerts: true };

    try {
      Object.assign(settings, JSON.parse(localStorage.getItem("f1Settings") || "{}"));
    } catch {}

    const picker = byId("timingSeries") || document.createElement("select");
    if (!picker.id) {
      picker.id = "timingSeries";
      picker.setAttribute("aria-label", "Timing series");
      picker.add(new Option("F1", "F1"));
      picker.add(new Option("F2", "F2"));
      byId("connection").before(picker);
    }

    function syncSeriesLabel() {
      const label = byId("seriesFallback");
      if (label) {
        label.textContent = picker.value;
        label.style.color = {F1:"#ff4444",F2:"#42b6f5",F3:"#60e6cc"}[picker.value];
      }
    }
    picker.addEventListener("change", syncSeriesLabel);
    syncSeriesLabel();

    let generation = 0;
    let demoMode = false, demoTimer, demoNextStart = 0;
    let socket = null;
    let f2 = null;
    let retryTimer;
    let lastFeedActivity = 0, hiddenAt = 0;
    let lastResumeCheck = 0;
    let pollTimer;
    let disconnected = false;
    let live = {};
    let immediate = {};
    const immediateChannels = new Set(["WeatherData", "SessionInfo"]);
    let buffer = [];
    let ready = false;
    let snapshotTime = null;
    let previousSession = "";
    const positions = new Map();
    const changes = new Map();

    const channels = [
      "DriverList", "TimingData", "TimingAppData", "LapCount",
      "SessionInfo", "SessionStatus", "TrackStatus", "WeatherData",
      "ExtrapolatedClock", "RaceControlMessages"
    ];

    const colours = {
      SOFT: "#ff4444", MEDIUM: "#ffda44", HARD: "#ffffff",
      INTERMEDIATE: "#39d353", WET: "#4488ff"
    };

    const flags = {
      "1": ["GREEN", "#123923", "#65f69a"],
      "2": ["YELLOW FLAG", "#594700", "#ffda44"],
      "4": ["SAFETY CAR", "#594700", "#ffda44"],
      "5": ["RED FLAG", "#661111", "#ff6666"],
      "6": ["VIRTUAL SAFETY CAR", "#594700", "#ffda44"],
      "7": ["VSC ENDING", "#594700", "#ffda44"]
    };


    // Calendar source: https://github.com/sportstimes/f1 (public schedule data).
    // Current season snapshot is a fallback when the remote calendar is unavailable.
    const scheduleFallback = {"f1":[{"name":"Australian","sessions":{"fp1":"2026-03-06T01:30:00Z","fp2":"2026-03-06T05:00:00Z","fp3":"2026-03-07T01:30:00Z","qualifying":"2026-03-07T05:00:00Z","gp":"2026-03-08T04:00:00Z"}},{"name":"Chinese","sessions":{"fp1":"2026-03-13T03:30:00Z","sprintQualifying":"2026-03-13T07:30:00Z","sprint":"2026-03-14T03:00:00Z","qualifying":"2026-03-14T07:00:00Z","gp":"2026-03-15T07:00:00Z"}},{"name":"Japanese","sessions":{"fp1":"2026-03-27T02:30:00Z","fp2":"2026-03-27T06:00:00Z","fp3":"2026-03-28T02:30:00Z","qualifying":"2026-03-28T06:00:00Z","gp":"2026-03-29T05:00:00Z"}},{"name":"Miami","sessions":{"fp1":"2026-05-01T16:00:00Z","sprintQualifying":"2026-05-01T20:30:00Z","sprint":"2026-05-02T16:00:00Z","qualifying":"2026-05-02T20:00:00Z","gp":"2026-05-03T17:00:00Z"}},{"name":"Canadian","sessions":{"fp1":"2026-05-22T16:30:00Z","sprintQualifying":"2026-05-22T20:30:00Z","sprint":"2026-05-23T16:00:00Z","qualifying":"2026-05-23T20:00:00Z","gp":"2026-05-24T20:00:00Z"}},{"name":"Monaco","sessions":{"fp1":"2026-06-05T11:30:00Z","fp2":"2026-06-05T15:00:00Z","fp3":"2026-06-06T10:30:00Z","qualifying":"2026-06-06T14:00:00Z","gp":"2026-06-07T13:00:00Z"}},{"name":"Barcelona-Catalunya","sessions":{"fp1":"2026-06-12T11:30:00Z","fp2":"2026-06-12T15:00:00Z","fp3":"2026-06-13T10:30:00Z","qualifying":"2026-06-13T14:00:00Z","gp":"2026-06-14T13:00:00Z"}},{"name":"Austrian","sessions":{"fp1":"2026-06-26T11:30:00Z","fp2":"2026-06-26T15:00:00Z","fp3":"2026-06-27T10:30:00Z","qualifying":"2026-06-27T14:00:00Z","gp":"2026-06-28T13:00:00Z"}},{"name":"British","sessions":{"fp1":"2026-07-03T11:30:00Z","sprintQualifying":"2026-07-03T15:30:00Z","sprint":"2026-07-04T11:00:00Z","qualifying":"2026-07-04T15:00:00Z","gp":"2026-07-05T14:00:00Z"}},{"name":"Belgian","sessions":{"fp1":"2026-07-17T11:30:00Z","fp2":"2026-07-17T15:00:00Z","fp3":"2026-07-18T10:30:00Z","qualifying":"2026-07-18T14:00:00Z","gp":"2026-07-19T13:00:00Z"}},{"name":"Hungarian","sessions":{"fp1":"2026-07-24T11:30:00Z","fp2":"2026-07-24T15:00:00Z","fp3":"2026-07-25T10:30:00Z","qualifying":"2026-07-25T14:00:00Z","gp":"2026-07-26T13:00:00Z"}},{"name":"Dutch","sessions":{"fp1":"2026-08-21T10:30:00Z","sprintQualifying":"2026-08-21T14:30:00Z","sprint":"2026-08-22T10:00:00Z","qualifying":"2026-08-22T14:00:00Z","gp":"2026-08-23T13:00:00Z"}},{"name":"Italian","sessions":{"fp1":"2026-09-04T10:30:00Z","fp2":"2026-09-04T14:00:00Z","fp3":"2026-09-05T10:30:00Z","qualifying":"2026-09-05T14:00:00Z","gp":"2026-09-06T13:00:00Z"}},{"name":"Spanish","sessions":{"fp1":"2026-09-11T11:30:00Z","fp2":"2026-09-11T15:00:00Z","fp3":"2026-09-12T10:30:00Z","qualifying":"2026-09-12T14:00:00Z","gp":"2026-09-13T13:00:00Z"}},{"name":"Azerbaijan","sessions":{"fp1":"2026-09-24T08:30:00Z","fp2":"2026-09-24T12:00:00Z","fp3":"2026-09-25T08:30:00Z","qualifying":"2026-09-25T12:00:00Z","gp":"2026-09-26T11:00:00Z"}},{"name":"Bahrain Grand Prix (Malaysia)","sessions":{"fp1":"2026-10-02T04:30:00Z","fp2":"2026-10-02T08:00:00Z","fp3":"2026-10-03T04:30:00Z","qualifying":"2026-10-03T08:00:00Z","gp":"2026-10-04T07:00:00Z"}},{"name":"Singapore","sessions":{"fp1":"2026-10-09T08:30:00Z","sprintQualifying":"2026-10-09T12:30:00Z","sprint":"2026-10-10T09:00:00Z","qualifying":"2026-10-10T13:00:00Z","gp":"2026-10-11T12:00:00Z"}},{"name":"United States","sessions":{"fp1":"2026-10-23T17:30:00Z","fp2":"2026-10-23T21:00:00Z","fp3":"2026-10-24T17:30:00Z","qualifying":"2026-10-24T21:00:00Z","gp":"2026-10-25T20:00:00Z"}},{"name":"Mexican","sessions":{"fp1":"2026-10-30T18:30:00Z","fp2":"2026-10-30T22:00:00Z","fp3":"2026-10-31T17:30:00Z","qualifying":"2026-10-31T21:00:00Z","gp":"2026-11-01T20:00:00Z"}},{"name":"Brazilian","sessions":{"fp1":"2026-11-06T15:30:00Z","fp2":"2026-11-06T19:00:00Z","fp3":"2026-11-07T14:30:00Z","qualifying":"2026-11-07T18:00:00Z","gp":"2026-11-08T17:00:00Z"}},{"name":"Las Vegas","sessions":{"fp1":"2026-11-20T00:30:00Z","fp2":"2026-11-20T04:00:00Z","fp3":"2026-11-21T00:30:00Z","qualifying":"2026-11-21T04:00:00Z","gp":"2026-11-22T04:00:00Z"}},{"name":"Qatar","sessions":{"fp1":"2026-11-27T13:30:00Z","fp2":"2026-11-27T17:00:00Z","fp3":"2026-11-28T14:30:00Z","qualifying":"2026-11-28T18:00:00Z","gp":"2026-11-29T16:00:00Z"}},{"name":"Abu Dhabi","sessions":{"fp1":"2026-12-04T09:30:00Z","fp2":"2026-12-04T13:00:00Z","fp3":"2026-12-05T10:30:00Z","qualifying":"2026-12-05T14:00:00Z","gp":"2026-12-06T13:00:00Z"}}],"f2":[{"name":"Australian","sessions":{"practice":"2026-03-05T23:00:00Z","qualifying":"2026-03-06T03:55:00Z","sprint":"2026-03-07T03:30:00Z","feature":"2026-03-08T00:25:00Z"}},{"name":"USA","sessions":{"practice":"2026-05-01T13:30:00Z","qualifying":"2026-05-01T18:30:00Z","sprint":"2026-05-02T14:00:00Z","feature":"2026-05-03T13:25:00Z"}},{"name":"Canada","sessions":{"practice":"2026-05-22T14:05:00Z","qualifying":"2026-05-22T18:20:00Z","sprint":"2026-05-23T18:10:00Z","feature":"2026-05-24T16:05:00Z"}},{"name":"Monaco","sessions":{"practice":"2026-06-04T13:00:00Z","qualifying":"2026-06-05T13:10:00Z","sprint":"2026-06-06T12:15:00Z","feature":"2026-06-07T07:25:00Z"}},{"name":"Spanish","sessions":{"practice":"2026-06-12T09:05:00Z","qualifying":"2026-06-12T13:55:00Z","sprint":"2026-06-13T12:15:00Z","feature":"2026-06-14T09:25:00Z"}},{"name":"Austrian","sessions":{"practice":"2026-06-26T09:05:00Z","qualifying":"2026-06-26T13:55:00Z","sprint":"2026-06-27T12:15:00Z","feature":"2026-06-28T08:10:00Z"}},{"name":"British","sessions":{"practice":"2026-07-03T09:00:00Z","qualifying":"2026-07-03T13:55:00Z","sprint":"2026-07-04T12:45:00Z","feature":"2026-07-05T10:15:00Z"}},{"name":"Belgian","sessions":{"practice":"2026-07-17T09:05:00Z","qualifying":"2026-07-17T13:55:00Z","sprint":"2026-07-18T12:15:00Z","feature":"2026-07-19T08:00:00Z"}},{"name":"Hungarian","sessions":{"practice":"2026-07-24T09:05:00Z","qualifying":"2026-07-24T13:55:00Z","sprint":"2026-07-25T12:15:00Z","feature":"2026-07-26T09:25:00Z"}},{"name":"Italian","sessions":{"practice":"2026-09-04T08:00:00Z","qualifying":"2026-09-04T12:55:00Z","sprint":"2026-09-05T12:15:00Z","feature":"2026-09-06T07:45:00Z"}},{"name":"Spanish","sessions":{"practice":"2026-09-11T09:05:00Z","qualifying":"2026-09-11T13:00:00Z","sprint":"2026-09-12T12:15:00Z","feature":"2026-09-13T09:25:00Z"}},{"name":"Azerbaijan","sessions":{"practice":"2026-09-24T06:00:00Z","sprint":"2026-09-25T04:15:00Z","qualifying":"2026-09-24T10:00:00Z","feature":"2026-09-26T07:00:00Z"}},{"name":"Qatar","sessions":{"practice":"2026-11-27T09:00:00Z","qualifying":"2026-11-27T13:00:00Z","sprint":"2026-11-28T10:00:00Z","feature":"2026-11-29T09:00:00Z"}},{"name":"Abu Dhabi","sessions":{"practice":"2026-12-04T07:55:00Z","qualifying":"2026-12-04T11:55:00Z","sprint":"2026-12-05T06:35:00Z","feature":"2026-12-06T06:40:00Z"}}]};
    const sessionLabels = {fp1:"Practice 1",fp2:"Practice 2",fp3:"Practice 3",practice:"Practice",qualifying:"Qualifying",sprintQualifying:"Sprint Qualifying",sprint:"Sprint",gp:"Race",feature:"Feature Race"};
    scheduleFallback.f3 = [{"name":"Australian","sessions":{"practice":"2026-03-05T21:50:00Z","qualifying":"2026-03-06T03:00:00Z","sprint":"2026-03-07T00:15:00Z","feature":"2026-03-07T21:50:00Z"}},{"name":"Monaco","sessions":{"practice":"2026-06-04T11:25:00Z","qualifying":"2026-06-05T09:05:00Z","sprint":"2026-06-06T08:45:00Z","feature":"2026-06-07T05:45:00Z"}},{"name":"Spanish","sessions":{"practice":"2026-06-12T07:55:00Z","qualifying":"2026-06-12T13:00:00Z","sprint":"2026-06-13T08:05:00Z","feature":"2026-06-14T06:40:00Z"}},{"name":"Austrian","sessions":{"practice":"2026-06-26T07:55:00Z","qualifying":"2026-06-26T13:00:00Z","sprint":"2026-06-27T08:05:00Z","feature":"2026-06-28T06:40:00Z"}},{"name":"British","sessions":{"practice":"2026-07-03T07:50:00Z","qualifying":"2026-07-03T13:00:00Z","sprint":"2026-07-04T08:35:00Z","feature":"2026-07-05T07:25:00Z"}},{"name":"Belgian","sessions":{"practice":"2026-07-17T07:55:00Z","qualifying":"2026-07-17T13:00:00Z","sprint":"2026-07-18T08:00:00Z","feature":"2026-07-19T06:30:00Z"}},{"name":"Hungarian","sessions":{"practice":"2026-07-24T07:55:00Z","qualifying":"2026-07-24T13:00:00Z","sprint":"2026-07-25T08:05:00Z","feature":"2026-07-26T06:40:00Z"}},{"name":"Italian","sessions":{"practice":"2026-09-04T06:35:00Z","qualifying":"2026-09-04T12:00:00Z","sprint":"2026-09-05T07:30:00Z","feature":"2026-09-06T06:15:00Z"}},{"name":"Spanish","sessions":{"practice":"2026-09-11T07:55:00Z","qualifying":"2026-09-11T16:25:00Z","sprint":"2026-09-12T09:05:00Z","feature":"2026-09-13T07:45:00Z"}}];
    let f1CompanionSchedule = [];
    let schedule = [], scheduleLoading = false, scheduleError = false, scheduleRequest = 0;
    // Official 2027 race weekends. Times come from the session calendar when published.
    const weekends2027 = [
      ["03-12", "Bahrain", "Bahrain"],
      ["03-19", "Saudi Arabian", "Jeddah"],
      ["04-02", "Australian", "Melbourne"],
      ["04-09", "Japanese"],
      ["04-16", "Chinese"],
      ["04-30", "Miami"],
      ["05-21", "Canadian", "Montreal"],
      ["06-04", "Monaco", "Monaco"],
      ["06-18", "Portuguese"],
      ["07-02", "British", "Silverstone"],
      ["07-09", "Austrian", "Spielberg"],
      ["07-23", "Belgian"],
      ["07-30", "Hungarian"],
      ["09-03", "Italian", "Monza"],
      ["09-10", "Spanish", "Madrid"],
      ["09-24", "Azerbaijan", "Baku"],
      ["10-01", "Turkish", "Istanbul"],
      ["10-08", "Singapore"],
      ["10-22", "United States"],
      ["10-29", "Mexico City", "Mexico City"],
      ["11-05", "São Paulo"],
      ["11-18", "Las Vegas"],
      ["12-03", "Qatar", "Lusail"],
      ["12-10", "Abu Dhabi", "Yas Island"],
    ];
    const dayMs = 86400000;
    const weekendDateFormat = new Intl.DateTimeFormat("en-GB", {
      timeZone:"UTC", day:"numeric", month:"short", year:"numeric"
    });

    function addWeekendDates(series, sessions = []) {
      const f3Rounds = new Set(["03-12","03-19","04-02","05-21","06-04","07-02","07-09","09-03","09-10","10-01"]);
      const weekends = weekends2027.flatMap(([date, f1, f2]) => {
        const race = series === "f1" ? f1 : series === "f2" || f3Rounds.has(date) ? f2 : null;
        if (!race) return [];
        const start = Date.parse("2027-"+date+"T00:00:00Z");
        const weekendEnd = start + 2 * dayMs;
        // Allow for sessions on adjacent UTC dates, including Las Vegas.
        const hasSessions = sessions.some(session => session.start >= start-dayMs && session.start < weekendEnd+2*dayMs);
        return hasSessions ? [] : [{race, name:"Session times TBC", start, weekendEnd}];
      });
      return sessions.concat(weekends);
    }

    function scheduledDate(entry) {
      if (entry.weekendEnd == null) return ukSessionDate(entry.start);
      return typeof weekendDateFormat.formatRange === "function"
        ? weekendDateFormat.formatRange(entry.start,entry.weekendEnd)
        : weekendDateFormat.format(entry.start)+" – "+weekendDateFormat.format(entry.weekendEnd);
    }

    function nextSessionAfter(entries, now) {
      return entries.filter(e => e.start > now).sort((a,b) => a.start-b.start)[0];
    }
    function flattenSchedule(races) {
      return (races || []).flatMap(r => Object.entries(r.sessions || {}).map(([key,value]) => ({
        race:r.name === "Spanish" && r.location !== "Madrid" && String(value).startsWith("2026-06") ? "Barcelona-Catalunya" : r.name, name:sessionLabels[key] || key, start:Date.parse(r.name === "Abu Dhabi" && String(value).startsWith("2026-12") ? ({practice:"2026-12-04T07:05:00Z",qualifying:String(value).includes("T11:55") || String(value).includes("T11:00") ? "2026-12-04T11:00:00Z" : value,sprint:"2026-12-05T12:15:00Z",feature:"2026-12-06T09:15:00Z"}[key] || value) : value)
      }))).filter(e => Number.isFinite(e.start));
    }
    async function loadSchedule() {
      const request = ++scheduleRequest, series = picker.value.toLowerCase(), year = new Date().getUTCFullYear();
      scheduleLoading = true; scheduleError = false; schedule = []; f1CompanionSchedule = []; updateNextSession();
      async function getYear(y, calendarSeries = series) {
        try {
          const response = await fetch(`https://raw.githubusercontent.com/sportstimes/f1/main/_db/${calendarSeries}/${y}.json`, {cache:"no-cache",signal:typeof AbortSignal?.timeout === "function" ? AbortSignal.timeout(8000) : undefined});
          if (!response.ok) throw new Error("calendar unavailable");
          const data = await response.json();
          if (!Array.isArray(data.races)) throw new Error("invalid calendar");
          const sessions = flattenSchedule(data.races);
          return y === 2027 ? addWeekendDates(calendarSeries, sessions) : sessions;
        } catch {
          if (y === 2027) return addWeekendDates(calendarSeries);
          if (y === 2026 && scheduleFallback[calendarSeries]) return flattenSchedule(scheduleFallback[calendarSeries]);
          throw new Error("calendar unavailable");
        }
      }
      try {
        const years = [...new Set([2026, 2027, year, year+1])].sort();
        const [calendars, companion] = await Promise.all([
          Promise.allSettled(years.map(y => getYear(y))),
          series === "f1" ? [] : Promise.allSettled(years.map(y => getYear(y,"f1")))
        ]);
        const entries = calendars.flatMap(result => result.status === "fulfilled" ? result.value : []);
        if (!entries.length) throw new Error("calendar unavailable");
        if (request !== scheduleRequest) return;
        schedule = entries;
        f1CompanionSchedule = companion.flatMap(result => result.status === "fulfilled" ? result.value : []);
      } catch { if (request === scheduleRequest) scheduleError = true; }
      if (request === scheduleRequest) {scheduleLoading = false; updateNextSession();}
    }
    const sessionEndObserved = new Map();
    let historySignature = "", historySeries = "", previousDefaultWeekend, weekendBeforeSeriesSwitch;
    function ukSessionDate(start) {
      if (!Number.isFinite(start)) return "";
      const date = new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",weekday:"short",day:"numeric",month:"short"}).format(start);
      const time = new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(start);
      return date+" "+time+"\u00a0UK";
    }
    function sessionIdentity(value) {
      const n=String(value||"").toLowerCase().replace(/[^a-z0-9]/g,"");
      if(n.includes("sprint")) return "sprint";
      if(n.includes("qualif")) return "qualifying";
      if(n.includes("practice")) return "practice";
      if(n.includes("feature") || n==="race2") return "feature";
      if(n==="race1") return "sprint";
      return n;
    }
    function currentSessionStart(info) {
      if (demoMode) return demoNextStart-300000;
      const raw = String(info.StartDate || "");
      const offset = String(info.GmtOffset || "");
      const start = Date.parse(raw && !/(Z|[+-]\d\d:\d\d)$/i.test(raw) ? raw+(offset ? (/^-/.test(offset)?"-":"+")+offset.replace(/^[+-]/,"").slice(0,5) : "Z") : raw);
      if (Number.isFinite(start)) return start;
      const name = String(info.Name || "").toLowerCase();
      const meeting = String(info.Meeting?.Name || "").toLowerCase();
      const found = schedule.filter(e=>e.start<=Date.now() && (picker.value === "F1" ? name===String(e.name).toLowerCase() : sessionIdentity(name)===sessionIdentity(e.name)) && (meeting.includes(String(e.race).toLowerCase()) || (e.race==="Abu Dhabi" && /yas marina/.test(meeting)))).sort((a,b)=>b.start-a.start)[0];
      return found?.start ?? NaN;
    }
    const archiveCache = new Map();
    let archiveRequest = 0;

    async function archiveRows(path) {
      if (archiveCache.has(path)) return archiveCache.get(path);
      const response = await fetch("https://api.openf1.org/v1/" + path);
      if (!response.ok) throw new Error("Results service unavailable");
      const rows = await response.json();
      if (!Array.isArray(rows)) throw new Error("Invalid response");
      if (rows.length) archiveCache.set(path, rows);
      return rows;
    }

    function closeResults() {
      archiveRequest++;
      document.body.classList.remove("show-session-results", "show-ended-session", "show-current-track-status");
    }

    // Classifications published by Formula 1 for the first three 2026 weekends.
    const early2026Results = {
      "Abu Dhabi": {"Practice 1":{"url":"https://www.the-race.com/formula-1/f1-abu-dhabi-grand-prix-practice-results/","rows":[["1","VER","1:26.381","—"],["2","LEC","+0.254s","—"],["3","HAM","+0.292s","—"],["4","PIA","+0.326s","—"],["5","IWA","+0.342s","—"],["6","ANT","+0.346s","—"],["7","VES","+0.642s","—"],["8","NOR","+0.676s","—"],["9","BEA","+0.859s","—"],["10","GAS","+0.902s","—"],["11","SAI","+0.975s","—"],["12","LIN","+0.999s","—"],["13","BOR","+1.118s","—"],["14","HUL","+1.155s","—"],["15","COL","+1.202s","—"],["16","LAW","+1.370s","—"],["17","ALB","+1.711s","—"],["18","CAM","+1.728s","—"],["19","PER","+2.360s","—"],["20","VAN","+2.383s","—"],["21","CRA","+2.861s","—"],["22","BOT","+5.021s","—"]]}},
      Australian: {
        "Practice 1": {
          url: "https://www.formula1.com/en/results/2026/races/1279/australia/practice/1",
          rows: [
            ["1","LEC","1:20.267","33"],
            ["2","HAM","+0.469s","30"],
            ["3","VER","+0.522s","27"],
            ["4","HAD","+0.820s","24"],
            ["5","LIN","+1.046s","22"],
            ["6","PIA","+1.075s","21"],
            ["7","RUS","+1.104s","26"],
            ["8","ANT","+1.109s","24"],
            ["9","BOR","+1.429s","23"],
            ["10","HUL","+1.702s","21"],
            ["11","OCO","+1.894s","28"],
            ["12","SAI","+2.056s","30"],
            ["13","LAW","+2.346s","28"],
            ["14","BEA","+2.415s","25"],
            ["15","ALB","+2.863s","24"],
            ["16","COL","+3.058s","26"],
            ["17","BOT","+3.755s","24"],
            ["18","GAS","+3.768s","27"],
            ["19","NOR","+4.124s","7"],
            ["20","PER","+4.353s","14"],
            ["21","STR","+30.067s","3"]
          ]
        },
        "Practice 2": {
          url: "https://www.formula1.com/en/results/2026/races/1279/australia/practice/2",
          rows: [
            ["1","PIA","1:19.729","26"],
            ["2","ANT","+0.214s","31"],
            ["3","RUS","+0.320s","28"],
            ["4","HAM","+0.321s","32"],
            ["5","LEC","+0.562s","30"],
            ["6","VER","+0.637s","13"],
            ["7","NOR","+1.065s","29"],
            ["8","LIN","+1.193s","30"],
            ["9","HAD","+1.212s","28"],
            ["10","OCO","+1.450s","29"],
            ["11","BEA","+1.597s","31"],
            ["12","HUL","+1.622s","34"],
            ["13","LAW","+1.629s","29"],
            ["14","BOR","+1.939s","28"],
            ["15","ALB","+2.118s","32"],
            ["16","GAS","+2.438s","16"],
            ["17","SAI","+2.524s","10"],
            ["18","COL","+2.890s","27"],
            ["19","BOT","+3.931s","28"],
            ["20","ALO","+4.933s","18"],
            ["21","STR","+6.087s","13"],
            ["22","PER","","2"]
          ]
        },
        "Practice 3": {
          url: "https://www.formula1.com/en/results/2026/races/1279/australia/practice/3",
          rows: [
            ["1","RUS","1:19.053","23"],
            ["2","HAM","+0.616s","22"],
            ["3","LEC","+0.774s","20"],
            ["4","PIA","+1.034s","17"],
            ["5","HAD","+1.084s","15"],
            ["6","VER","+1.144s","15"],
            ["7","ANT","+1.271s","18"],
            ["8","NOR","+1.390s","22"],
            ["9","BOR","+1.406s","19"],
            ["10","BEA","+1.725s","18"],
            ["11","LIN","+1.785s","15"],
            ["12","LAW","+1.837s","13"],
            ["13","OCO","+1.930s","19"],
            ["14","HUL","+2.014s","22"],
            ["15","GAS","+2.018s","26"],
            ["16","COL","+2.360s","22"],
            ["17","ALB","+2.611s","17"],
            ["18","ALO","+3.667s","20"],
            ["19","BOT","+4.461s","12"],
            ["20","PER","+5.344s","21"],
            ["21","SAI","","1"]
          ]
        },
        "Qualifying": {
          url: "https://www.formula1.com/en/results/2026/races/1279/australia/qualifying",
          rows: [
            ["1","RUS","1:19.507","1:18.934","1:18.518","22"],
            ["2","ANT","1:20.120","1:19.435","1:18.811","18"],
            ["3","HAD","1:20.023","1:19.653","1:19.303","19"],
            ["4","LEC","1:20.226","1:19.357","1:19.327","24"],
            ["5","PIA","1:19.664","1:19.525","1:19.380","26"],
            ["6","NOR","1:20.010","1:19.882","1:19.475","26"],
            ["7","HAM","1:19.811","1:19.921","1:19.478","25"],
            ["8","LAW","1:20.491","1:20.144","1:19.994","24"],
            ["9","LIN","1:20.409","1:19.971","1:21.247","25"],
            ["10","BOR","1:20.495","1:20.221","","14"],
            ["11","HUL","1:21.024","1:20.303","","18"],
            ["12","BEA","1:21.247","1:20.311","","18"],
            ["13","OCO","1:20.759","1:20.491","","18"],
            ["14","GAS","1:21.138","1:20.501","","18"],
            ["15","ALB","1:21.051","1:20.941","","19"],
            ["16","COL","1:21.200","1:21.270","","18"],
            ["17","ALO","1:21.969","","","10"],
            ["18","PER","1:22.605","","","7"],
            ["19","BOT","1:23.244","","","8"]
          ]
        },
        "Race": {
          url: "https://www.formula1.com/en/results/2026/races/1279/australia/race-result",
          rows: [
            ["1","RUS","58","1:23:06.801","25"],
            ["2","ANT","58","+2.974s","18"],
            ["3","LEC","58","+15.519s","15"],
            ["4","HAM","58","+16.144s","12"],
            ["5","NOR","58","+51.741s","10"],
            ["6","VER","58","+54.617s","8"],
            ["7","BEA","57","+1 lap","6"],
            ["8","LIN","57","+1 lap","4"],
            ["9","BOR","57","+1 lap","2"],
            ["10","GAS","57","+1 lap","1"],
            ["11","OCO","57","+1 lap","0"],
            ["12","ALB","57","+1 lap","0"],
            ["13","LAW","57","+1 lap","0"],
            ["14","COL","56","+2 laps","0"],
            ["15","SAI","56","+2 laps","0"],
            ["16","PER","55","+3 laps","0"],
            ["NC","STR","43","+15 laps","0"],
            ["NC","ALO","21","DNF","0"],
            ["NC","BOT","15","DNF","0"],
            ["NC","HAD","10","DNF","0"],
            ["NC","PIA","0","DNS","0"],
            ["NC","HUL","0","DNS","0"]
          ]
        }
      },
      Chinese: {
        "Practice 1": {
          url: "https://www.formula1.com/en/results/2026/races/1280/china/practice/1",
          rows: [
            ["1","RUS","1:32.741","29"],
            ["2","ANT","+0.120s","30"],
            ["3","NOR","+0.555s","29"],
            ["4","PIA","+0.731s","28"],
            ["5","LEC","+0.858s","28"],
            ["6","HAM","+1.388s","26"],
            ["7","BEA","+1.685s","28"],
            ["8","VER","+1.800s","24"],
            ["9","HUL","+1.898s","27"],
            ["10","GAS","+1.935s","28"],
            ["11","LAW","+2.032s","29"],
            ["12","BOR","+2.087s","26"],
            ["13","HAD","+2.115s","26"],
            ["14","OCO","+2.136s","25"],
            ["15","COL","+2.206s","26"],
            ["16","ALB","+2.739s","31"],
            ["17","SAI","+2.938s","18"],
            ["18","ALO","+3.115s","18"],
            ["19","BOT","+3.316s","25"],
            ["20","STR","+4.483s","20"],
            ["21","LIN","+5.155s","6"],
            ["22","PER","+6.459s","13"]
          ]
        },
        "Sprint Qualifying": {
          url: "https://www.formula1.com/en/results/2026/races/1280/china/sprint-qualifying",
          rows: [
            ["1","RUS","1:33.030","1:32.241","1:31.520","13"],
            ["2","ANT","1:33.455","1:32.291","1:31.809","13"],
            ["3","NOR","1:33.783","1:33.086","1:32.141","13"],
            ["4","HAM","1:33.148","1:33.042","1:32.161","15"],
            ["5","PIA","1:33.813","1:33.038","1:32.224","13"],
            ["6","LEC","1:33.194","1:32.602","1:32.528","16"],
            ["7","GAS","1:33.970","1:33.405","1:32.888","15"],
            ["8","VER","1:34.170","1:33.564","1:33.254","17"],
            ["9","BEA","1:34.280","1:33.501","1:33.409","16"],
            ["10","HAD","1:34.447","1:33.620","1:33.723","15"],
            ["11","HUL","1:33.997","1:33.635","","14"],
            ["12","OCO","1:34.087","1:33.639","","13"],
            ["13","LAW","1:34.110","1:33.714","","13"],
            ["14","BOR","1:34.291","1:33.774","","14"],
            ["15","LIN","1:34.495","1:34.048","","13"],
            ["16","COL","1:34.592","1:34.327","","12"],
            ["17","SAI","1:34.761","","","6"],
            ["18","ALB","1:35.305","","","6"],
            ["19","ALO","1:35.581","","","5"],
            ["20","STR","1:36.151","","","7"],
            ["21","BOT","1:37.378","","","8"]
          ]
        },
        "Sprint": {
          url: "https://www.formula1.com/en/results/2026/races/1280/china/sprint-results",
          rows: [
            ["1","RUS","19","33:38.998","8"],
            ["2","LEC","19","+0.674s","7"],
            ["3","HAM","19","+2.554s","6"],
            ["4","NOR","19","+4.433s","5"],
            ["5","ANT","19","+5.688s","4"],
            ["6","PIA","19","+6.809s","3"],
            ["7","LAW","19","+10.900s","2"],
            ["8","BEA","19","+11.271s","1"],
            ["9","VER","19","+11.619s","0"],
            ["10","OCO","19","+13.887s","0"],
            ["11","GAS","19","+14.780s","0"],
            ["12","SAI","19","+15.753s","0"],
            ["13","BOR","19","+15.858s","0"],
            ["14","COL","19","+16.393s","0"],
            ["15","HAD","19","+16.430s","0"],
            ["16","ALB","19","+20.014s","0"],
            ["17","ALO","19","+21.599s","0"],
            ["18","STR","19","+21.971s","0"],
            ["19","PER","19","+28.241s","0"],
            ["NC","HUL","12","DNF","0"],
            ["NC","BOT","12","DNF","0"],
            ["NC","LIN","11","DNF","0"]
          ]
        },
        "Qualifying": {
          url: "https://www.formula1.com/en/results/2026/races/1280/china/qualifying",
          rows: [
            ["1","ANT","1:33.305","1:32.443","1:32.064","15"],
            ["2","RUS","1:33.262","1:32.523","1:32.286","13"],
            ["3","HAM","1:33.522","1:32.567","1:32.415","19"],
            ["4","LEC","1:33.175","1:32.486","1:32.428","20"],
            ["5","PIA","1:33.590","1:33.130","1:32.550","20"],
            ["6","NOR","1:33.535","1:32.910","1:32.608","20"],
            ["7","GAS","1:33.788","1:33.003","1:32.873","21"],
            ["8","VER","1:33.417","1:33.098","1:33.002","20"],
            ["9","HAD","1:33.632","1:33.352","1:33.121","20"],
            ["10","BEA","1:33.687","1:33.197","1:33.292","19"],
            ["11","HUL","1:34.116","1:33.354","","12"],
            ["12","COL","1:33.634","1:33.357","","15"],
            ["13","OCO","1:33.974","1:33.538","","14"],
            ["14","LAW","1:34.139","1:33.765","","15"],
            ["15","LIN","1:33.906","1:33.784","","15"],
            ["16","BOR","1:33.549","1:33.965","","14"],
            ["17","SAI","1:34.317","","","10"],
            ["18","ALB","1:34.772","","","10"],
            ["19","ALO","1:35.203","","","9"],
            ["20","BOT","1:35.436","","","9"],
            ["21","STR","1:35.995","","","9"],
            ["22","PER","1:36.906","","","6"]
          ]
        },
        "Race": {
          url: "https://www.formula1.com/en/results/2026/races/1280/china/race-result",
          rows: [
            ["1","ANT","56","1:33:15.607","25"],
            ["2","RUS","56","+5.515s","18"],
            ["3","HAM","56","+25.267s","15"],
            ["4","LEC","56","+28.894s","12"],
            ["5","BEA","56","+57.268s","10"],
            ["6","GAS","56","+59.647s","8"],
            ["7","LAW","56","+80.588s","6"],
            ["8","HAD","56","+87.247s","4"],
            ["9","SAI","55","+1 lap","2"],
            ["10","COL","55","+1 lap","1"],
            ["11","HUL","55","+1 lap","0"],
            ["12","LIN","55","+1 lap","0"],
            ["13","BOT","55","+1 lap","0"],
            ["14","OCO","55","+1 lap","0"],
            ["15","PER","55","+1 lap","0"],
            ["NC","VER","45","DNF","0"],
            ["NC","ALO","32","DNF","0"],
            ["NC","STR","9","DNF","0"],
            ["NC","PIA","0","DNS","0"],
            ["NC","NOR","0","DNS","0"],
            ["NC","BOR","0","DNS","0"],
            ["NC","ALB","0","DNS","0"]
          ]
        }
      },
      Japanese: {
        "Practice 1": {
          url: "https://www.formula1.com/en/results/2026/races/1281/japan/practice/1",
          rows: [
            ["1","RUS","1:31.666","27"],
            ["2","ANT","+0.026s","26"],
            ["3","NOR","+0.132s","20"],
            ["4","PIA","+0.199s","23"],
            ["5","LEC","+0.289s","25"],
            ["6","HAM","+0.374s","23"],
            ["7","VER","+0.791s","27"],
            ["8","LAW","+0.863s","27"],
            ["9","OCO","+0.935s","23"],
            ["10","LIN","+0.999s","29"],
            ["11","BOR","+1.093s","27"],
            ["12","HUL","+1.132s","26"],
            ["13","HAD","+1.137s","27"],
            ["14","BEA","+1.234s","27"],
            ["15","GAS","+1.312s","25"],
            ["16","COL","+1.695s","24"],
            ["17","SAI","+1.717s","26"],
            ["18","ALB","+2.031s","22"],
            ["19","PER","+2.555s","18"],
            ["20","BOT","+2.824s","24"],
            ["21","STR","+3.628s","22"],
            ["22","CRA","+4.696s","11"]
          ]
        },
        "Practice 2": {
          url: "https://www.formula1.com/en/results/2026/races/1281/japan/practice/2",
          rows: [
            ["1","PIA","1:30.133","29"],
            ["2","ANT","+0.092s","28"],
            ["3","RUS","+0.205s","29"],
            ["4","NOR","+0.516s","17"],
            ["5","LEC","+0.713s","28"],
            ["6","HAM","+0.847s","27"],
            ["7","HUL","+1.308s","27"],
            ["8","ALB","+1.363s","30"],
            ["9","BEA","+1.365s","28"],
            ["10","VER","+1.376s","29"],
            ["11","OCO","+1.399s","30"],
            ["12","LAW","+1.457s","31"],
            ["13","SAI","+1.475s","30"],
            ["14","GAS","+1.601s","29"],
            ["15","HAD","+1.626s","29"],
            ["16","BOR","+1.800s","11"],
            ["17","COL","+2.305s","28"],
            ["18","BOT","+2.482s","28"],
            ["19","ALO","+3.463s","24"],
            ["20","PER","+3.556s","14"],
            ["21","STR","+3.818s","21"],
            ["22","LIN","","1"]
          ]
        },
        "Practice 3": {
          url: "https://www.formula1.com/en/results/2026/races/1281/japan/practice/3",
          rows: [
            ["1","ANT","1:29.362","18"],
            ["2","RUS","+0.254s","18"],
            ["3","LEC","+0.867s","20"],
            ["4","PIA","+1.002s","19"],
            ["5","HAM","+1.021s","23"],
            ["6","NOR","+1.238s","13"],
            ["7","HUL","+1.296s","21"],
            ["8","VER","+1.548s","22"],
            ["9","BOR","+1.638s","21"],
            ["10","GAS","+1.720s","20"],
            ["11","HAD","+1.732s","21"],
            ["12","LAW","+1.735s","21"],
            ["13","LIN","+1.926s","17"],
            ["14","OCO","+1.964s","22"],
            ["15","BEA","+2.196s","18"],
            ["16","ALB","+2.371s","20"],
            ["17","COL","+2.397s","25"],
            ["18","SAI","+2.467s","26"],
            ["19","BOT","+3.141s","20"],
            ["20","PER","+3.178s","18"],
            ["21","STR","+4.123s","19"],
            ["22","ALO","+4.167s","14"]
          ]
        },
        "Qualifying": {
          url: "https://www.formula1.com/en/results/2026/races/1281/japan/qualifying",
          rows: [
            ["1","ANT","1:30.035","1:29.048","1:28.778","15"],
            ["2","RUS","1:29.967","1:29.686","1:29.076","21"],
            ["3","PIA","1:30.200","1:29.451","1:29.132","20"],
            ["4","LEC","1:29.915","1:29.303","1:29.405","18"],
            ["5","NOR","1:30.401","1:29.795","1:29.409","20"],
            ["6","HAM","1:30.309","1:29.589","1:29.567","20"],
            ["7","GAS","1:30.584","1:29.874","1:29.691","18"],
            ["8","HAD","1:30.662","1:30.104","1:29.978","17"],
            ["9","BOR","1:30.359","1:29.990","1:30.274","20"],
            ["10","LIN","1:30.781","1:30.109","1:30.319","21"],
            ["11","VER","1:30.519","1:30.262","","12"],
            ["12","OCO","1:30.915","1:30.309","","15"],
            ["13","HUL","1:30.358","1:30.387","","14"],
            ["14","LAW","1:30.657","1:30.495","","15"],
            ["15","COL","1:30.931","1:30.627","","12"],
            ["16","SAI","1:30.927","1:31.033","","15"],
            ["17","ALB","1:31.088","","","9"],
            ["18","BEA","1:31.090","","","9"],
            ["19","PER","1:32.206","","","6"],
            ["20","BOT","1:32.330","","","9"],
            ["21","ALO","1:32.646","","","9"],
            ["22","STR","1:32.920","","","9"]
          ]
        },
        "Race": {
          url: "https://www.formula1.com/en/results/2026/races/1281/japan/race-result",
          rows: [
            ["1","ANT","53","1:28:03.403","25"],
            ["2","PIA","53","+13.722s","18"],
            ["3","LEC","53","+15.270s","15"],
            ["4","RUS","53","+15.754s","12"],
            ["5","NOR","53","+23.479s","10"],
            ["6","HAM","53","+25.037s","8"],
            ["7","GAS","53","+32.340s","6"],
            ["8","VER","53","+32.677s","4"],
            ["9","LAW","53","+50.180s","2"],
            ["10","OCO","53","+51.216s","1"],
            ["11","HUL","53","+52.280s","0"],
            ["12","HAD","53","+56.154s","0"],
            ["13","BOR","53","+59.078s","0"],
            ["14","LIN","53","+59.848s","0"],
            ["15","SAI","53","+65.008s","0"],
            ["16","COL","53","+65.773s","0"],
            ["17","PER","53","+92.453s","0"],
            ["18","ALO","52","+1 lap","0"],
            ["19","BOT","52","+1 lap","0"],
            ["20","ALB","51","+2 laps","0"],
            ["NC","STR","30","DNF","0"],
            ["NC","BEA","20","DNF","0"]
          ]
        }
      }
    };

    function savedTimingKey(start) { return "race-final:F1:"+Math.round(start/60000); }
    function saveFinalTiming(session) {
      if (demoMode || picker.value !== "F1" || !ready || !/^(finished|finalised|ends|ended)$/i.test(String(live.SessionStatus?.Status||""))) return;
      const start = currentSessionStart(session);
      if (!Number.isFinite(start)) return;
      const rows = Object.entries(live.TimingData?.Lines||{}).filter(([,r])=>Number(r.Position)>0).sort((a,b)=>Number(a[1].Position)-Number(b[1].Position)).map(([k,r])=>[r.Position,live.DriverList?.[k]?.Tla||"#"+k,r.BestLapTime?.Value||"—",r.LastLapTime?.Value||"—",r.NumberOfLaps??"—"]);
      if (!rows.length) return;
      try { localStorage.setItem(savedTimingKey(start),JSON.stringify(rows)); } catch {}
    }
    function showSavedTiming(entry, status) {
      let rows;
      try { rows=JSON.parse(localStorage.getItem(savedTimingKey(entry.start))||"null"); } catch {}
      if (!rows?.length) return false;
      const table=document.createElement("table");
      const head=table.createTHead().insertRow();
      for(const label of ["Pos","Driver","Best lap","Last lap","Laps"]) {const th=document.createElement("th");th.textContent=label;head.append(th);}
      const body=table.createTBody();
      for(const values of rows){const row=body.insertRow();for(const value of values)row.insertCell().textContent=value;}
      status.replaceChildren(table,span("Saved final live timing"));
      document.body.classList.add("show-ended-session");
      return true;
    }
    async function showResults(entry) {
      const request = ++archiveRequest;
      const panel = byId("sessionResults");
      const status = document.createElement("div");
      panel.replaceChildren(status);
      document.body.classList.add("show-session-results");
      if (entry.start > Date.now()) {
        status.textContent = "Session has not started";
        return;
      }
      saveFinalTiming(immediate.SessionInfo || {});
      if (showSavedTiming(entry,status)) return;
      status.textContent = "Loading session results…";
      const year = new Date(entry.start).getUTCFullYear();
      const official = year === 2026 ? early2026Results[entry.race]?.[entry.name] : null;
      if (official) {
        const qualifying = entry.name.includes("Qualifying");
        const race = entry.name === "Race" || entry.name === "Sprint";
        const columns = ["Pos","Driver",...(qualifying ? ["Q1","Q2","Q3","Laps"] : race ? ["Laps","Time / Retired","Pts"] : ["Time / Gap","Laps"])];
        const table = document.createElement("table");
        const header = table.createTHead().insertRow();
        for (const label of columns) {
          const cell = document.createElement("th");
          cell.scope = "col";
          cell.textContent = label;
          header.append(cell);
        }
        const body = table.createTBody();
        for (const values of official.rows) {
          const row = body.insertRow();
          for (const value of values) row.insertCell().textContent = value || "—";
        }
        const source = document.createElement("a");
        source.href = official.url;
        source.textContent = "Official session results";
        source.style.color = "#55e9ff";
        status.replaceChildren(table,source);
        queueMicrotask(() => {
          if (request === archiveRequest) document.body.classList.add("show-ended-session");
        });
        return;
      }
      try {
        const sessions = await archiveRows("sessions?year="+year);
        const norm = name => name.toLowerCase().replace("sprint shootout","sprint qualifying").replace("sprint race","sprint");
        const session = sessions.filter(s => norm(s.session_name) === norm(entry.name) && Math.abs(Date.parse(s.date_start)-entry.start)<36*3600000)
          .sort((a,b)=>Math.abs(Date.parse(a.date_start)-entry.start)-Math.abs(Date.parse(b.date_start)-entry.start))[0];
        if (request !== archiveRequest) return;
        if (!session) { status.textContent = "Session unavailable in results archive"; return; }
        const query = "?session_key="+session.session_key;
        const rows = await archiveRows("session_result"+query);
        if (request !== archiveRequest) return;
        if (!rows.length) { status.textContent = "Awaiting published results"; return; }
        document.body.classList.add("show-ended-session");
        let drivers = await archiveRows("drivers"+query).catch(()=>[]);
            if (!drivers.length && quali) drivers = await archiveRows("drivers?session_key="+quali.session_key).catch(()=>[]);
        if (request !== archiveRequest) return;
        const names = new Map(drivers.map(d=>[d.driver_number,d.name_acronym || d.broadcast_name]));
        const table = document.createElement("table");
        const quali = /qualifying|shootout/i.test(entry.name);
        const race = /^(race|sprint)$/i.test(entry.name);
        const labels = ["Pos","Driver",...(quali?["Q1","Q2","Q3"]:["Time","Gap"]),"Laps",...(race?["Pts"]:[])];
        const header = table.createTHead().insertRow();
        labels.forEach(label=>{const th=document.createElement("th");th.textContent=label;header.append(th);});
        const body = table.createTBody();
        function time(value) {
          if (typeof value !== "number") return value ?? "—";
          const ms = Math.round(value*1000);
          return Math.floor(ms/60000)+":"+((ms%60000)/1000).toFixed(3).padStart(6,"0");
        }
        for (const r of rows.slice().sort((a,b)=>(a.position??999)-(b.position??999))) {
          const state = r.dsq?"DSQ":r.dns?"DNS":r.dnf?"DNF":null;
          const gap = r.gap_to_leader;
          const values = [r.position ?? "—",names.get(r.driver_number)||"#"+r.driver_number,
            ...(quali?[0,1,2].map(i=>time(r.duration?.[i])):[state || time(r.duration),typeof gap==="number"?(gap?"+"+gap.toFixed(3):"—"):gap]),
            r.number_of_laps,...(race?[r.points]:[])];
          const row = body.insertRow();
          values.forEach(value=>{row.insertCell().textContent=value??"—";});
        }
        status.replaceChildren(table);
      } catch {
        if (request === archiveRequest && !showSavedTiming(entry,status)) status.textContent = "Historical results service unavailable. Tap the session to retry.";
      }
    }

    const juniorResults = [
      {"date":"2026-03-08","url":"https://www.fiaformula3.com/en/racing/2026/melbourne","sprint":"B. Del Pino","rows":[["1","Ugo Ugochukwu UGO","42:59.653","25"],["2","Freddie Slater SLA","+0.693s","18"],["3","Taito Kato KAI","+2.272s","15"],["4","Bruno Del Pino DEL","+2.716s","13"],["5","Maciej Gladysz GLA","+3.253s","10"]]},
      {"date":"2026-06-07","url":"https://www.fiaformula3.com/en/racing/2026/monte-carlo","sprint":"G. Xie","rows":[["1","Brando Badoer BAD","41:14.986","25"],["2","Théophile Naël NAE","+0.527s","18"],["3","Freddie Slater SLA","+17.240s","16"],["4","Ugo Ugochukwu UGO","+17.962s","12"],["5","Ernesto Rivera RIV","+21.965s","10"]]},
      {"date":"2026-06-14","url":"https://www.fiaformula3.com/en/racing/2026/barcelona","sprint":"J. Wharton","rows":[["1","Théophile Naël NAE","39:36.183","25"],["2","Hiyu Yamakoshi YAM","+0.740s","19"],["3","Ugo Ugochukwu UGO","+7.110s","15"],["4","Brando Badoer BAD","+9.257s","12"],["5","Enzo Deligny DIL","+10.359s","10"]]},
      {"date":"2026-06-28","url":"https://www.fiaformula3.com/en/racing/2026/spielberg","sprint":"E. Rivera","rows":[["1","Noah Stromsted STR","39:16.300","26"],["2","Ugo Ugochukwu UGO","+1.373s","18"],["3","Freddie Slater SLA","+2.043s","15"],["4","Pedro Clerot CLE","+3.095s","12"],["5","Jin Nakamura NAK","+4.066s","10"]]},
      {"date":"2026-07-05","url":"https://www.fiaformula3.com/en/racing/2026/silverstone","sprint":"U. Ugochukwu","rows":[["1","Maciej Gladysz GLA","40:51.625","25"],["2","Freddie Slater SLA","+0.908s","18"],["3","Ugo Ugochukwu UGO","+1.160s","15"],["4","Louis Sharp SHA","+2.858s","12"],["5","Noah Stromsted STR","+3.269s","10"]]},
      {"date":"2026-07-19","url":"https://www.fiaformula3.com/en/racing/2026/spa-francorchamps","sprint":"J. Nakamura","rows":[["1","Ernesto Rivera RIV","34:44.732","25"],["2","Hiyu Yamakoshi YAM","+1.685s","18"],["3","Freddie Slater SLA","+4.453s","15"],["4","Mattia Colnaghi COL","+4.927s","12"],["5","Maciej Gladysz GLA","+5.337s","10"]]},
      {"date":"2026-07-26","url":"https://www.fiaformula3.com/en/racing/2026/budapest","sprint":"T. Naël","rows":[["1","Freddie Slater SLA","43:51.807","26"],["2","Ugo Ugochukwu UGO","+1.484s","18"],["3","Brando Badoer BAD","+3.098s","15"],["4","Mattia Colnaghi COL","+3.380s","12"],["5","Tuukka Taponen TAP","+5.973s","10"]]},
      {"date":"2026-09-06","url":"https://www.fiaformula3.com/en/racing/2026/monza","sprint":"T. Kato","rows":[["1","Nicola Lacorte LAC","40:35.487","25"],["2","Tuukka Taponen TAP","+0.723s","18"],["3","Taito Kato KAI","+2.212s","15"],["4","Yevan David DAV","+4.041s","12"],["5","Kanato Le KLE","+4.403s","10"]]},
      {"date":"2026-09-13","url":"https://www.fiaformula3.com/en/racing/2026/madrid","sprint":"T. Naël","rows":[["1","Tuukka Taponen TAP","37:25.407","26"],["2","Ugo Ugochukwu UGO","+1.398s","18"],["3","Pedro Clerot CLE","+2.302s","15"],["4","Taito Kato KAI","+2.701s","12"],["5","Mattia Colnaghi COL","+3.321s","10"]]}
    ];
    function showF3Session(entry) {
      closeResults();
      const panel = byId("sessionResults");
      panel.replaceChildren();
      document.body.classList.add("show-session-results");
      const round = juniorResults.find(item => {
        const offset = entry.start - Date.parse(item.date);
        return offset >= -4*dayMs && offset < dayMs;
      });
      if (entry.start > Date.now() || !round) {
        panel.textContent = entry.start > Date.now() ? "Session has not started" : "Results unavailable";
        return;
      }
      if (/feature/i.test(entry.name)) {
        const table = document.createElement("table");
        const head = table.createTHead().insertRow();
        for (const title of ["Pos","Driver","Time / Gap","Pts"]) {
          const th = document.createElement("th");
          th.textContent = title;
          head.append(th);
        }
        const body = table.createTBody();
        for (const result of round.rows) {
          const row = body.insertRow();
          for (const value of result) row.insertCell().textContent = value;
        }
        panel.append(table);
      } else if (/sprint/i.test(entry.name)) {
        panel.append(span("Sprint winner · " + round.sprint));
      }
      const link = document.createElement("a");
      link.href = round.url;
      link.style.cssText = "display:block;color:#55e9ff";
      link.textContent = "Official weekend results";
      panel.append(link);
    }

    function standingsPage(series, kind) {
      const page = document.createElement("section");
      page.className = "weekend-page season-schedule";
      page.dataset.week = "2026-" + kind + "-standings";
      const drivers = kind === "drivers";
      const title = "2026 " + (drivers ? "Driver" : "Team") + " Standings";
      const heading = document.createElement("h2");
      heading.textContent = title;
      const status = document.createElement("p");
      status.setAttribute("role","status");
      const source = document.createElement("a");
      source.href = series === "f3" ? "https://www.fiaformula3.com/en/standings/2026/" + kind : series === "f2"
        ? "https://www.fiaformula2.com/en/standings/2026/" + kind
        : "https://www.formula1.com/en/results/2026/" + kind;
      source.textContent = "Official standings";
      page.append(heading, status, source);
      if (series === "f3") return page;
      const f2 = drivers
        ? [["A. Dunne",219],["N. Tsolov",213],["R. Camara",207],["G. Mini",175],["N. Leon",157],["D. Beganovic",137],["M. Stenshorne",118],["J. Dürksen",100],["L. van Hoepen",96],["K. Maini",94],["R. Miyata",82],["T. Inthraphuvasak",71],["O. Goethe",55],["R. Villagomez",43],["J. Bennett",38],["R. Bilinski",36],["S. Montoya",31],["E. Fittipaldi",28],["C. Herta",26],["M. Boya",21],["N. Varrone",15],["C. Shields",10],["H. Yamakoshi",2],["U. Ugochukwu",2],["N. Lacorte",0],["N. Pino",0],["F. Slater",0]]
        : [["Campos Racing",370],["Rodin Motorsport",337],["Invicta Racing",307],["MP Motorsport",230],["DAMS Lucas Oil",174],["ART Grand Prix",165],["TRIDENT",134],["Hitech",108],["Van Amersfoort Racing",62],["PREMA Racing",51],["AIX Racing",38]];
      let loading = false;
      page.loadStandings = async () => {
        if (loading || page.querySelector("table")) return;
        loading = true;
        status.textContent = "Loading standings…";
        try {
          let rows;
          if (series === "f2") {
            rows = f2.map(([name,points],index) => [index+1,name,points]);
            status.textContent = "Standings as of 1 December 2026";
          } else {
            const endpoint = drivers ? "driverstandings" : "constructorstandings";
            const response = await fetch("https://api.jolpi.ca/ergast/f1/2026/" + endpoint + "/?limit=100");
            if (!response.ok) throw new Error("Standings unavailable");
            const payload = await response.json();
            const list = payload.MRData.StandingsTable.StandingsLists[0];
            rows = list[drivers ? "DriverStandings" : "ConstructorStandings"].map(row => [
              row.position,
              drivers ? row.Driver.givenName + " " + row.Driver.familyName : row.Constructor.name,
              row.points
            ]);
            status.textContent = "After round " + list.round;
          }
          if (!rows.length) throw new Error("No standings returned");
          const table = document.createElement("table");
          const header = table.createTHead().insertRow();
          for (const label of ["Pos", drivers ? "Driver" : "Team", "Points"]) {
            const cell = document.createElement("th");
            cell.scope = "col";
            cell.textContent = label;
            header.append(cell);
          }
          const body = table.createTBody();
          for (const values of rows) {
            const row = body.insertRow();
            for (const value of values) row.insertCell().textContent = value;
          }
          page.insertBefore(table,source);
        } catch {
          status.textContent = "Standings unavailable. See the official standings below.";
        } finally {
          loading = false;
        }
      };
      return page;
    }

    function seasonSchedulePage(series) {
      const page = document.createElement("section");
      page.className = "weekend-page season-schedule";
      page.dataset.week = "2027-schedule";
      page.setAttribute("aria-label","2027 schedule");
      const heading = document.createElement("h2");
      heading.textContent = "2027 Schedule";
      const table = document.createElement("table");
      const header = table.createTHead().insertRow();
      for (const label of ["Round","Venue","Dates"]) {
        const cell = document.createElement("th");
        cell.scope = "col";
        cell.textContent = label;
        header.append(cell);
      }
      const rows = table.createTBody();
      if (series === "f1") {
        const testing = rows.insertRow();
        testing.insertCell().textContent = "Testing";
        const link = document.createElement("a");
        link.href = "https://www.formula1.com/en/racing/2027/pre-season-testing";
        link.textContent = "Bahrain · Day 1–4 times TBC";
        testing.insertCell().append(link);
        testing.insertCell().textContent = scheduledDate({
          start:Date.UTC(2027,1,24), weekendEnd:Date.UTC(2027,1,27)
        });
      }
      addWeekendDates(series).forEach((event,index) => {
        const row = rows.insertRow();
        row.insertCell().textContent = index+1;
        row.insertCell().textContent = event.race;
        row.insertCell().textContent = scheduledDate(event);
      });
      page.append(heading,table);
      return page;
    }

    function addNonRacingWeekends(series, entries, companion) {
      if (series === "f1" || !entries.length) return entries;
      const finish = entry => entry.weekendEnd ?? entry.start;
      const races = companion.filter(entry => entry.name === "Race" || entry.weekendEnd != null);
      const markers = races.filter(race => !entries.some(entry =>
        Math.abs(finish(entry)-finish(race)) < 3*dayMs
      )).map(race => {
        const weekendEnd = race.weekendEnd ?? Date.parse(new Date(race.start).toISOString().slice(0,10));
        return {race:race.race, start:race.weekendEnd != null ? race.start : weekendEnd-2*dayMs, weekendEnd,
          name:"No " + series.toUpperCase() + " race this weekend"};
      });
      return entries.concat(markers);
    }

    function updateSessionHistory() {
      const info = immediate.SessionInfo || {};
      const start = currentSessionStart(info);
      byId("currentDate").textContent = ukSessionDate(start);
      const ended = /^(finished|finalised|ends|ended)$/i.test(String(live.SessionStatus?.Status || ""));
      const key = [picker.value,info.Meeting?.Key,info.Key,info.Name,Number.isFinite(start)?start:""].join("/");
      let end = sessionEndObserved.get(key);
      if (ready && ended && (info.Key != null || info.Meeting?.Key != null)) {
        if (!end && !demoMode) try { end=Number(localStorage.getItem("race-ended:"+key))||0; } catch {}
        if (!end) {end=Date.now();if(!demoMode) try {localStorage.setItem("race-ended:"+key,String(end));} catch {}}
        sessionEndObserved.set(key,end);
      }
      const now = Date.now();
      const next = demoMode ? {start:demoNextStart} : nextSessionAfter(schedule,now);
      const pastEndWindow = ended && end && now - end >= 3600000;
      const nearNextSession = next && next.weekendEnd == null && next.start - now <= 3600000;
      byId("currentSessionHeading").textContent = ready && pastEndWindow ? "LAST SESSION" : "CURRENT SESSION";
      const betweenSessions = Boolean(pastEndWindow && !nearNextSession);
      byId("currentSessionHeading").parentElement.classList.toggle("between-sessions", betweenSessions);
      byId("mapPositionLabel").classList.toggle("between-sessions", betweenSessions);
      const strip = byId("sessionStrip");
      const liveCard = document.querySelector('.race[data-section="sessions"]');
      const series = picker.value.toLowerCase();
      if (scheduleLoading && weekendBeforeSeriesSwitch && !demoMode) return;
      const seriesEntries = demoMode
        ? flattenSchedule(scheduleFallback[series] || []).concat(addWeekendDates(series))
        : schedule;
      const companion = demoMode
        ? flattenSchedule(scheduleFallback.f1).concat(addWeekendDates("f1"))
        : f1CompanionSchedule;
      const entries = addNonRacingWeekends(series,seriesEntries,companion)
        .slice().sort((a,b) => a.start-b.start);
      const cutoff = Number.isFinite(start) ? start : Date.now();
      const weekendKey = entry => new Date(entry.start).getUTCFullYear()+"|"+entry.race;
      const finalSessionByWeekend = new Map(entries.map(entry => [weekendKey(entry), entry]));
      const ukCalendar = new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/London",year:"numeric",month:"2-digit",day:"2-digit"});
      const ukDay = value => {
        const parts = Object.fromEntries(ukCalendar.formatToParts(value).map(({type,value}) => [type,value]));
        return Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day));
      };
      const today = ukDay(Date.now());
      const openedWeekends = [...finalSessionByWeekend].filter(([,entry]) => {
        const raceDay = new Date(ukDay(entry.weekendEnd ?? entry.start));
        const daysSinceFriday = (raceDay.getUTCDay()+2)%7;
        raceDay.setUTCDate(raceDay.getUTCDate()-daysSinceFriday);
        return raceDay.getTime() <= today;
      });
      const defaultWeekend = openedWeekends.pop()?.[0] || finalSessionByWeekend.keys().next().value;
      const weekendEntries = entries.filter(entry => weekendKey(entry) === defaultWeekend);
      const anchor = weekendEntries.filter(entry => entry.start <= cutoff + 60000).pop() || weekendEntries[0];
      const signature = JSON.stringify([series,demoMode,anchor?.start,entries,Number.isFinite(start)?start:null,ready,ended,String(live.SessionStatus?.Status || "")]);
      if (signature === historySignature) return;
      historySignature = signature;
      closeResults();
      const oldPage = strip.children[Math.round(strip.scrollLeft / Math.max(1,strip.clientWidth))];
      const oldWeek = oldPage?.dataset.week;
      const oldEntry = oldPage?.selectedEntry;
      const wasHistorical = document.body.classList.contains("show-session-results");
      const weeks = new Map();
      for (const entry of entries) {
        if (series !== "f1" && entry.weekendEnd == null && entry !== anchor && entry.start < anchor.start && entry.start <= Date.now() && !/^(sprint(?: race)?|feature(?: race)?|race(?: [12])?)$/i.test(entry.name)) continue;
        const key = weekendKey(entry);
        if (!weeks.has(key)) weeks.set(key,[]);
        weeks.get(key).push(entry);
      }
      const nav = byId("weekendSessions");
      nav.replaceChildren();
      document.body.classList.remove("show-season-schedule");
      strip.replaceChildren();
      const homeButton = byId("returnToCurrentWeekend");
      homeButton.onclick = null;
      if (!anchor) { liveCard.hidden=false; strip.append(liveCard); strip.onscroll=null; return; }
      const liveWeek = weekendKey(anchor);
      let visible;
      function select(page, entry, tapped = false) {
        strip.querySelector(".weekend-page.is-selected")?.classList.remove("is-selected");
        page.classList.add("is-selected");
        const showingSchedule = page.classList.contains("season-schedule");
        document.body.classList.toggle("show-season-schedule", showingSchedule);
        if (showingSchedule) {
          page.loadStandings?.();
          closeResults();
          nav.replaceChildren();
          return;
        }
        page.selectedEntry = entry;
        const isLive = page.dataset.week === liveWeek && entry === anchor;
        const matchesFeedSession = isLive && (picker.value === "F2" ? sessionIdentity(info.Name || info.Type) === sessionIdentity(entry.name) && (Number.isFinite(start) ? Math.abs(entry.start-start)<60000 : /abu dhabi|yas marina/i.test(String(info.Meeting?.Name)) && entry.race==="Abu Dhabi" && Math.abs(Date.now()-entry.start)<86400000) : Number.isFinite(start) && Math.abs(entry.start - start) < 60000);
        const activeFeedSession = matchesFeedSession && ready && !demoMode &&
          /^(started|running|green|resumed)$/i.test(String(live.SessionStatus?.Status || ""));
        const currentF1Feed = series === "f1" && matchesFeedSession && (!ended || entry.start > Date.now());
        const archived = series === "f1" &&
          (!isLive || (!demoMode && !currentF1Feed));
        if (entry.weekendEnd != null) {
          closeResults();
          byId("sessionResults").replaceChildren(span(entry.name));
          document.body.classList.add("show-session-results");
        } else if (!demoMode && entry.start > Date.now() && !matchesFeedSession) {
          closeResults();
          byId("sessionResults").replaceChildren(span("Session has not started"));
          document.body.classList.add("show-session-results");
        } else if (series === "f2" && !matchesFeedSession) {
          closeResults();
          byId("sessionResults").replaceChildren(span("Awaiting timing data for this session"));
          document.body.classList.add("show-session-results");
        } else if (series === "f3" && (!isLive || ended || (tapped && !activeFeedSession))) showF3Session(entry);
        else if (archived) showResults(entry); else closeResults();
        const completedEarlier = entry.weekendEnd == null && entry.start < anchor.start && entry.start <= Date.now();
        document.body.classList.toggle("show-current-track-status", isLive && entry.weekendEnd == null && (demoMode || matchesFeedSession));
        document.body.classList.toggle("show-ended-session", completedEarlier || (matchesFeedSession && ended));
        page.querySelector(".weekend-date").textContent = scheduledDate(entry);
        nav.replaceChildren();
        const labels = {"Practice 1":"FP1","Practice 2":"FP2","Practice 3":"FP3","Qualifying":"Quali","Sprint Qualifying":"Sprint Quali"};
        for (const option of weeks.get(page.dataset.week)) {
          if (option.weekendEnd != null) continue;
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = labels[option.name] || option.name;
          button.setAttribute("aria-pressed",String(option === entry));
          button.onclick = () => select(page,option,true);
          nav.append(button);
        }
      }
      let schedulePageAdded = false;
      for (const [key, sessions] of weeks) {
        if (!schedulePageAdded && key.startsWith("2027|")) {
          strip.append(standingsPage(series,"drivers"), standingsPage(series,"teams"), seasonSchedulePage(series));
          schedulePageAdded = true;
        }
        const page = document.createElement("section");
        page.className = "weekend-page";
        page.dataset.week = key;
        const lastSession = sessions.at(-1);
        page.dataset.weekendEnd = lastSession.weekendEnd ?? lastSession.start;
        const heading = document.createElement("h2");
        heading.className = "weekend-title";
        const race = sessions[0].race;
        heading.textContent = series === "f1" && !/grand prix|\\bgp\\b/i.test(race) ? race + " Grand Prix" : race;
        page.selectedEntry = key === liveWeek ? anchor : sessions[sessions.length-1];
        if (key === liveWeek) {
          // Timing updates still need these elements on date-only and off-weekend pages.
          liveCard.hidden = page.selectedEntry.weekendEnd != null;
          liveCard.dataset.scheduledRace = race;
          page.append(liveCard);
        }
        const details = document.createElement("div");
        details.className = "weekend-details session-history-card";
        const entry = page.selectedEntry;
        details.hidden = key === liveWeek && page.selectedEntry.weekendEnd == null;
        const circuit = circuitMatch({Meeting:{Name:entry.race}}, window.raceCircuitLayouts || {}, false);
        if (circuit?.d) {
          const map = document.createElementNS(svgNS,"svg");
          map.setAttribute("viewBox","0 0 160 100");
          map.setAttribute("class","weekend-circuit");
          map.setAttribute("role","img");
          map.setAttribute("aria-label",circuit.name + " circuit layout");
          const outline = document.createElementNS(svgNS,"path");
          outline.setAttribute("d",circuit.d);
          map.append(outline);
          details.append(map);
        } else {
          details.append(span("Circuit layout unavailable","history-note"));
        }
        page.append(details, heading, span(scheduledDate(entry),"history-date weekend-date"));
        strip.append(page);
      }
      const pages = Array.from(strip.children);
      const currentPage = pages.find(page => page.dataset.week === liveWeek);
      const previous = weekendBeforeSeriesSwitch;
      let matchingPage;
      if (previous) {
        const sameKey = pages.find(page => page.dataset.week === previous.week);
        const distance = page => Math.abs(Number(page.dataset.weekendEnd) - Number(previous.weekendEnd));
        matchingPage = sameKey;
        if (!matchingPage && previous.weekendEnd) {
          matchingPage = pages.filter(page => distance(page) < 3*dayMs)
            .sort((a,b) => distance(a)-distance(b))[0];
        }
        weekendBeforeSeriesSwitch = null;
      }
      visible = matchingPage || pages.find(page => historySeries === series && oldWeek !== previousDefaultWeekend && page.dataset.week === oldWeek) || currentPage;
      homeButton.onclick = () => {
        visible = currentPage;
        strip.scrollLeft = pages.indexOf(currentPage) * strip.clientWidth;
        select(currentPage, anchor);
      };
      historySeries = series;
      previousDefaultWeekend = liveWeek;
      strip.scrollLeft = pages.indexOf(visible)*strip.clientWidth;
      const preserved = historySeries === series && oldWeek === visible.dataset.week && oldEntry && wasHistorical && oldEntry.start !== anchor.start ? weeks.get(oldWeek)?.find(e => e.start === oldEntry.start && e.name === oldEntry.name) : null;
      select(visible,preserved || visible.selectedEntry);
      strip.onscroll = () => {
        const page = pages[Math.round(strip.scrollLeft / Math.max(1,strip.clientWidth))];
        if (page && page !== visible) { visible=page; select(page,page.selectedEntry); }
      };
    }

    function updateNextSession() {
      updateSessionHistory();
      renderCircuit(immediate.SessionInfo || {});
      if (!byId("nextSession") || !byId("nextDate") || !byId("nextCountdown")) return;
      const now = Date.now(), next = demoMode ? {race:"Demo",name:"Practice",start:demoNextStart} : nextSessionAfter(schedule,now);
      if (!next) {
        if (byId("nextVenue")) byId("nextVenue").textContent = "";
        byId("nextSession").textContent = scheduleError ? "Schedule unavailable" : "";
        byId("nextDate").textContent = ""; byId("nextCountdown").textContent = ""; return;
      }
      if (byId("nextVenue")) byId("nextVenue").textContent = next.race || "";
      byId("nextSession").textContent = next.name;
      byId("nextDate").textContent = scheduledDate(next);
      if (next.weekendEnd != null) {
        byId("nextCountdown").textContent = "";
        return;
      }
      let seconds = Math.max(0,Math.ceil((next.start-now)/1000));
      const days=Math.floor(seconds/86400), hours=Math.floor(seconds/3600)%24, minutes=Math.floor(seconds/60)%60;
      byId("nextCountdown").textContent = (days ? days+"d " : "") + [hours,minutes,seconds%60].map(n=>String(n).padStart(2,"0")).join(":");
    }

    function save() {
      try {
        localStorage.setItem("f1Settings", JSON.stringify(settings));
      } catch {}
    }

    function status(text, colour) {
      byId("connection").textContent = text;
      byId("connection").style.color = colour;
    }

    function merge(target, source) {
      if (!source || typeof source !== "object") return;
      for (const [key, value] of Object.entries(source)) {
        if (["__proto__", "prototype", "constructor"].includes(key)) continue;
        if (value && typeof value === "object" && !Array.isArray(value)) {
          if (!target[key] || typeof target[key] !== "object") target[key] = {};
          merge(target[key], value);
        } else {
          target[key] = value;
        }
      }
    }

    function queue(channel, data) {
      const received = Date.now();
      lastFeedActivity = received;
      if (channel === "__snapshot") {
        if (snapshotTime === null) snapshotTime = received;
        const delayed = {};
        for (const [key, value] of Object.entries(data || {})) {
          if (immediateChannels.has(key)) {
            immediate[key] ||= {};
            merge(immediate[key], value);
          } else delayed[key] = value;
        }
        const info=immediate.SessionInfo||{};
        if (picker.value==="F1" && info.Type==="Race" && Date.now()<currentSessionStart(info) && !/^(started|running|finished|finalised|ended)$/i.test(String(delayed.SessionStatus?.Status||""))) {
          const key=["F1",info.Season||info.StartDate||info.Meeting?.Key,info.Meeting?.Key,info.Key].join("/");
          const rows=Object.entries(delayed.TimingData?.Lines||{}).filter(([,v])=>Number(v.Position)>0).map(([k,v])=>({position:Number(v.Position),driver_number:delayed.DriverList?.[k]?.RacingNumber||k})).sort((a,b)=>a.position-b.position);
          if(rows.length) immediateRaceGrids.set(key,{rows,drivers:Object.values(delayed.DriverList||{}).map(d=>({driver_number:d.RacingNumber,name_acronym:d.Tla,team_name:d.TeamName,team_colour:d.TeamColour,country_code:d.CountryCode}))});
        }
        buffer.push({ received, channel, data: delayed });
        // Completed snapshots are historical, not TV-delayed. Do not flush a running session.
        if (!ready && /^(finished|finalised|ends|ended)$/i.test(String(delayed.SessionStatus?.Status || ""))) {
          live = delayed; ready = true; buffer.pop();
        }
        render();
      } else if (immediateChannels.has(channel)) {
        immediate[channel] ||= {};
        merge(immediate[channel], data);
        render();
      } else {
        buffer.push({ received, channel, data });
      }
    }

    function processBuffer() {
      const cutoff = Date.now() - settings.delay * 1000;
      let changed = false;
      while (buffer.length && buffer[0].received <= cutoff) {
        const { channel, data, received } = buffer.shift();
        const before = ["TimingData","LapCount","__snapshot"].includes(channel) ? {TimingData: JSON.parse(JSON.stringify(live.TimingData||{})), LapCount: {...live.LapCount}} : null;
        if (channel === "__snapshot") {
          live = data || {};
          ready = true;
        } else if (channel === "__radioSnapshot") {
          observeRadio(data,true);
        } else if (channel === "TeamRadio") {
          observeRadio(data);
        } else if (channel === "__pitSnapshot") {
          live.PitStopSeries = data;
          observePitStops(data,true);
        } else if (channel === "PitStopSeries") {
          live.PitStopSeries ||= {};
          merge(live.PitStopSeries,data);
          observePitStops(live.PitStopSeries);
        } else if (channel === "GPSPositions") {
          live.GPSPositions = data;
        } else {
          live[channel] ||= {};
          merge(live[channel], data);
        }
        if(before) observeMapTiming(before,live,received);
        changed = true;
      }
      if (changed || !ready) render();
    }

    function span(value, className) {
      const el = document.createElement("span");
      el.textContent = value;
      if (className) el.className = className;
      return el;
    }

    function lapSeconds(text) {
      const match = /^(\d+):(\d+(?:\.\d+)?)$/.exec(text || "");
      return match ? Number(match[1]) * 60 + Number(match[2]) : null;
    }

    function lastLapDelta(value, reference, leader) {
      const driver = lapSeconds(value), base = lapSeconds(reference);
      if (driver == null || base == null || driver <= 0 || base <= 0) return "—";
      if (leader) return "REF";
      const delta = Math.round((driver - base) * 1000) / 1000;
      return (delta >= 0 ? "+" : "−") + Math.abs(delta).toFixed(3);
    }

    function updateClock() {
      const phaseLabel = byId("qualifyingPhase");
      const qualifying = picker.value === "F1" && /qualifying/i.test(immediate.SessionInfo?.Name || immediate.SessionInfo?.Type || "");
      const part = Number(live.TimingData?.SessionPart ?? live.SessionData?.Series?.[Object.keys(live.SessionData?.Series || {}).pop()]?.QualifyingPart);
      phaseLabel.textContent = ready && qualifying && !/^(finished|finalised|ends|ended)$/i.test(String(live.SessionStatus?.Status || "")) && part >= 1 && part <= 3 ? (/sprint/i.test(immediate.SessionInfo?.Name || "") ? "SQ" : "Q") + part : "";
      phaseLabel.hidden = !phaseLabel.textContent;
      if (!ready) { byId("lap").textContent = ""; return; }
      if (immediate.SessionInfo?.Type === "Race" || (picker.value !== "F1" && /sprint|feature|race/i.test(immediate.SessionInfo?.Name || ""))) {
        if (picker.value !== "F1" && live.LapCount?.CurrentLap == null) byId("lap").textContent = live.ExtrapolatedClock?.Remaining || "";
        return;
      }
      if (["Finished", "Finalised", "Ends"].includes(live.SessionStatus?.Status)) {
        byId("lap").textContent = "";
        return;
      }

      const clock = live.ExtrapolatedClock;
      const parts = clock?.Remaining?.split(":").map(Number);
      if (parts?.length !== 3 || !parts.every(Number.isFinite)) return;
      let remaining = parts[0] * 3600 + parts[1] * 60 + parts[2];
      const utc = Date.parse(clock.Utc);
      if (clock.Extrapolating && Number.isFinite(utc)) {
        remaining -= Math.max(0, (Date.now() - settings.delay * 1000 - utc) / 1000);
      }
      const seconds = Math.max(0, Math.ceil(remaining));
      byId("lap").textContent =
        String(Math.floor(seconds / 60)).padStart(2, "0") + ":" +
        String(seconds % 60).padStart(2, "0");
    }

    function racePhase(series, isRace, status, track) {
      if (series !== "F1" || !isRace) return {};
      const state = String(status || "").toLowerCase().replace(/[\s_-]/g, "");
      if (state === "formationlap" || state === "formation") return {status:"FORMATION LAP", flag:(!track || track === "1") ? "FORMATION LAP" : null};
      if (state === "inactive" || state === "notstarted" || state === "prestart") return {status:"PRE-RACE", flag:track === "1" ? "TRACK OPEN" : null};
      if (state === "started") return {status:"RACE UNDERWAY"};
      return {};
    }

    function latestIncident(messages, drivers) {
      const entries = Object.entries(messages || {}).filter(([,item]) =>
        /\b(incident|collision|investigat\w*|penalt\w*|track limits|lap time deleted|stopped|debris|no further action|noted|impeding|unsafe release)\b/i.test(String(item?.Message || "")));
      entries.sort(([a,x],[b,y]) => (Date.parse(y.Utc || "") || 0) - (Date.parse(x.Utc || "") || 0) || Number(b)-Number(a));
      const item = entries[0]?.[1];
      if (!item) return null;
      const message = String(item.Message).trim();
      const numbers = new Set();
      if (item.RacingNumber != null && String(item.RacingNumber)) numbers.add(String(item.RacingNumber));
      for (const match of message.matchAll(/\bCAR(?:S)?\s+(\d{1,3})(?:\s*(?:AND|&)\s*(\d{1,3}))?/gi)) {
        numbers.add(match[1]);
        if (match[2]) numbers.add(match[2]);
      }
      const keys = new Set(Object.entries(drivers || {}).filter(([key,driver]) => {
        const code = String(driver.Tla || "").toUpperCase();
        return numbers.has(String(driver.RacingNumber || key)) ||
          (code.length === 3 && (message.toUpperCase().match(/\b[A-Z0-9]{3}\b/g) || []).includes(code));
      }).map(([key])=>key));
      return {message,keys};
    }
    function renderIncident(ended) {
      const bar = byId("incidentAlerts");
      bar.hidden = ended || !settings.incidentAlerts;
      const incident = ready && !bar.hidden ? latestIncident(live.RaceControlMessages?.Messages,live.DriverList) : null;
      const label = byId("incidentMessage");
      const text = bar.hidden ? "" : incident?.message || (!ready ? "Awaiting race control" : picker.value !== "F1" && !demoMode ? picker.value + " incident feed unavailable" : "No incidents reported");
      if (label.textContent !== text) label.textContent = text;
      label.title = text;
      bar.classList.toggle("has-incident",!!incident);
      return incident?.keys || new Set();
    }

    function pitAccessLabels(trackMessage, messages, raceRunning) {
      const access = new Map();
      const ordered = Object.entries(messages || {}).sort(([a,x],[b,y])=>(Date.parse(x.Utc||"")||0)-(Date.parse(y.Utc||"")||0)||Number(a)-Number(b));
      const now = Date.now()-settings.delay*1000;
      for (const [,item] of ordered) {
        for (const match of String(item?.Message||"").matchAll(/\bPIT(?:\s+LANE)?\s+(ENTRY|EXIT)\s+(?:(?:IS|NOW)\s+)*(OPEN(?:ED)?|CLOSED)\b/gi)) {
          access.set(match[1].toUpperCase(),{state:match[2].toUpperCase()==="CLOSED"?"CLOSED":"OPEN",at:Date.parse(item.Utc||"")});
        }
      }
      return Array.from(access,([gate,v])=>({gate,...v})).filter(v=>v.state==="CLOSED" && (!raceRunning || (Number.isFinite(v.at) && now-v.at<60000))).map(v=>"PIT "+v.gate+" CLOSED");
    }

    function flagAppearance(isReady, ended, track, label) {
      const neutral = ["#242830", "#ffffff", "AWAITING TRACK STATUS", ""];
      if (!isReady) return neutral;
      if (ended) return ["repeating-conic-gradient(#fff 0% 25%, #080a0c 0% 50%) 0 0 / 30px 30px", "#fff", "SESSION ENDED", "pattern"];
      const status = String(track?.Status || "");
      const message = String(track?.Message || "").toLowerCase();
      if (/slippery|oil on track|surface flag/.test(message)) return ["repeating-linear-gradient(90deg,#ffdb00 0 20px,#ed2525 20px 40px)", "#fff", "SLIPPERY SURFACE", "pattern"];
      if (/track closed/.test(message)) return ["#e31b23", "#fff", "TRACK CLOSED", ""];
      if (label === "FORMATION LAP") return ["#83cfff", "#10283a", label, ""];
      if (status === "1") return ["#35d05b", "#07140a", label, ""];
      if (status === "2") return ["#ffdb00", "#151515", label, ""];
      if (status === "4" && /safety\s*car\s*(ending|in this lap)|sc\s*(ending|in this lap)/i.test(message)) return ["#ffdb00", "#151515", "SAFETY CAR ENDING", ""];
      if (status === "4") return ["#ffdb00", "#151515", "SC", ""];
      if (status === "5") return ["#e31b23", "#fff", label, ""];
      if (status === "6") return ["#ffdb00", "#151515", "VSC", ""];
      if (status === "7") return ["#ffdb00", "#151515", "VSC ENDING", ""];
      return neutral;
    }

    // Team logo references: 2026 F1 team assets and the official F2 teams page.
    const f2Logos = {"Invicta Racing":"https://res.cloudinary.com/prod-f2f3/d_common:f2:fallback.webp/c_lfill,w_96/q_auto/v1770000000/common/f2/2026/invictaracing/2026invictaracinglogowhite.webp","Hitech":"https://res.cloudinary.com/prod-f2f3/d_common:f2:fallback.webp/c_lfill,w_96/q_auto/v1770000000/common/f2/2026/hitech/2026hitechlogowhite.webp","Campos Racing":"https://res.cloudinary.com/prod-f2f3/d_common:f2:fallback.webp/c_lfill,w_96/q_auto/v1770000000/common/f2/2026/camposracing/2026camposracinglogowhite.webp","DAMS Lucas Oil":"https://res.cloudinary.com/prod-f2f3/d_common:f2:fallback.webp/c_lfill,w_96/q_auto/v1770000000/common/f2/2026/damslucasoil/2026damslucasoillogowhite.webp","MP Motorsport":"https://res.cloudinary.com/prod-f2f3/d_common:f2:fallback.webp/c_lfill,w_96/q_auto/v1770000000/common/f2/2026/mpmotorsport/2026mpmotorsportlogowhite.webp","PREMA Racing":"https://res.cloudinary.com/prod-f2f3/d_common:f2:fallback.webp/c_lfill,w_96/q_auto/v1770000000/common/f2/2026/premaracing/2026premaracinglogowhite.webp","Rodin Motorsport":"https://res.cloudinary.com/prod-f2f3/d_common:f2:fallback.webp/c_lfill,w_96/q_auto/v1770000000/common/f2/2026/rodinmotorsport/2026rodinmotorsportlogowhite.webp","ART Grand Prix":"https://res.cloudinary.com/prod-f2f3/d_common:f2:fallback.webp/c_lfill,w_96/q_auto/v1770000000/common/f2/2026/artgrandprix/2026artgrandprixlogowhite.webp","AIX Racing":"https://res.cloudinary.com/prod-f2f3/d_common:f2:fallback.webp/c_lfill,w_96/q_auto/v1770000000/common/f2/2026/aixracing/2026aixracinglogowhite.webp","Van Amersfoort Racing":"https://res.cloudinary.com/prod-f2f3/d_common:f2:fallback.webp/c_lfill,w_96/q_auto/v1770000000/common/f2/2026/vanamersfoortracing/2026vanamersfoortracinglogowhite.webp","TRIDENT":"https://res.cloudinary.com/prod-f2f3/d_common:f2:fallback.webp/c_lfill,w_96/q_auto/v1770000000/common/f2/2026/trident/2026tridentlogowhite.webp"};
    const f2Teams = {"1":"Invicta Racing","2":"Invicta Racing","3":"Hitech","4":"Hitech","5":"Campos Racing","6":"Campos Racing","7":"DAMS Lucas Oil","8":"DAMS Lucas Oil","9":"MP Motorsport","10":"MP Motorsport","11":"PREMA Racing","12":"PREMA Racing","14":"Rodin Motorsport","15":"Rodin Motorsport","16":"ART Grand Prix","17":"ART Grand Prix","20":"AIX Racing","21":"AIX Racing","22":"Van Amersfoort Racing","23":"Van Amersfoort Racing","24":"TRIDENT","25":"TRIDENT"};
    const f1LogoTeams = ["Racing Bull","Red Bull Racing","Aston Martin","Mercedes","Ferrari","Mclaren","Alpine","Haas","Audi","Williams","Cadillac"];
    function teamLogoInfo(driver, series, season) {
      if (series === "F2") {
        const team = driver.TeamName || (String(season || "").includes("2026") ? f2Teams[String(driver.RacingNumber)] : null);
        return {team, url:f2Logos[team]};
      }
      const name = String(driver.TeamName || "").toLowerCase();
      const file = f1LogoTeams.find(t=>name.includes(t.toLowerCase())) || (name.includes("red bull") ? "Red Bull Racing" : null);
      return {team:driver.TeamName || file, url:file ? "https://raw.githubusercontent.com/teresakrchen/f1-team-logo-2026/main/" + encodeURIComponent(file + ".avif") : null};
    }
    function teamLogoCell(driver, series, season) {
      const {team,url} = teamLogoInfo(driver,series,season);
      const cell = span("—","team-logo");
      if (team) cell.title = team;
      if (!url) return cell;
      const img = document.createElement("img");
      img.alt = team || "Team";
      img.src = url;
      img.decoding = "async";
      img.onerror = () => { cell.textContent = "—"; };
      cell.replaceChildren(img);
      return cell;
    }

    const circuitAliases = {"qa-2004":"qatar|losail|lusail","au-1953":"australian|australia","bh-2002":"bahrain","cn-2004":"chinese|china","es-1991":"barcelona|catalunya|catalonia","es-2026":"madrid|madring|spanish","mc-1929":"monaco|monte carlo","ca-1978":"canadian|canada","at-1969":"austrian|austria","gb-1948":"british|great britain|united kingdom","hu-1986":"hungarian|hungary","be-1925":"belgian|belgium|spa","it-1922":"italian|italy","sg-2008":"singapore","jp-1962":"japanese|japan","us-2012":"united states|usa|austin|cota","mx-1962":"mexican|mexico","br-1940":"brazilian|brazil|sao paulo","ae-2009":"abu dhabi|yas marina","nl-1948":"dutch|netherlands","sa-2021":"saudi arabian|saudi arabia","us-2022":"miami","az-2016":"azerbaijan","us-2023":"las vegas","pt-2008":"portimao|algarve","it-1953":"imola|emilia romagna"};
    function circuitMatch(session, maps, isDemo) {
      if (isDemo && session?.Meeting?.DemoCircuit) return maps[session.Meeting.DemoCircuit];
      const normalize = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
      const meeting = session?.Meeting || {};
      const names = [meeting.Circuit?.ShortName,meeting.Circuit?.Name,meeting.Location,meeting.Name,meeting.Country?.Name].map(normalize).filter(Boolean);
      for (const name of names) {
        const candidates = Object.entries(maps).flatMap(([id,map]) => [map.name,map.location,...(circuitAliases[id] || "").split("|")].map(normalize).filter(Boolean).map(alias=>({id,alias}))).filter(({alias})=>(" "+name+" ").includes(" "+alias+" ")).sort((a,b)=>b.alias.length-a.alias.length);
        if (candidates.length) return maps[candidates[0].id];
      }
      return null;
    }
    let gpsGeometry = null, gpsGeometryKey = "", gpsAttempt = 0, demoMapStarted = 0;
    const svgNS = "http://www.w3.org/2000/svg";
    async function loadGPSGeometry(session) {
      const circuit = session.Meeting?.Circuit?.Key;
      const year = Number(session.Season || String(session.StartDate || "").slice(0,4));
      if (!circuit || !year || demoMode) return;
      const key = circuit + "/" + year;
      if (gpsGeometryKey !== key) { gpsGeometryKey = key; gpsGeometry = null; gpsAttempt = 0; }
      if (gpsGeometry || Date.now() - gpsAttempt < 120000) return;
      gpsAttempt = Date.now();
      try {
        const response = await fetch("https://api.multiviewer.app/api/v1/circuits/" + key);
        if (!response.ok) return;
        const map = await response.json();
        if (gpsGeometryKey !== key || !Array.isArray(map.x) || !Array.isArray(map.y) || map.x.length !== map.y.length || map.x.length < 20) return;
        const x = map.x.map(Number), y = map.y.map(Number);
        if (![...x,...y].every(Number.isFinite)) return;
        const minX = Math.min(...x), maxX = Math.max(...x), minY = Math.min(...y), maxY = Math.max(...y);
        const scale = Math.min(144 / (maxX-minX), 84 / (maxY-minY));
        if (!Number.isFinite(scale) || scale <= 0) return;
        const project = (px,py) => [80 + (px-(minX+maxX)/2)*scale, 50 - (py-(minY+maxY)/2)*scale];
        const d = x.map((px,i) => (i ? "L" : "M") + project(px,y[i]).map(v=>v.toFixed(2)).join(" ")).join("") + "Z";
        gpsGeometry = {d,project};
        if (!demoMode) render();
      } catch {}
    }
    async function decodeGPS(value) {
      if (value && typeof value === "object") return value;
      if (typeof value !== "string") return null;
      try {
        const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        return JSON.parse(await new Response(stream).text());
      } catch { return null; }
    }
    function latestGPS(value) {
      const snapshots = value?.Position;
      if (!snapshots) return null;
      const frames = Object.values(snapshots).filter(frame=>frame?.Entries);
      return frames.sort((a,b)=>String(a.Timestamp||"").localeCompare(String(b.Timestamp||""))).pop()?.Entries || null;
    }
    async function queueGPS(value, id) {
      const decoded = await decodeGPS(value);
      const entries = latestGPS(decoded);
      if (id === generation && entries) queue("GPSPositions", entries);
    }
    const mapAnchors = new Map();
    function sectorTime(row,i) {
      const v=row?.Sectors?.[i]?.Value, n=lapSeconds(String(v||"")) ?? Number(v);
      return Number.isFinite(n)&&n>0?n:null;
    }
    function lapPace(row) {
      const sectors=[0,1,2].map(i=>sectorTime(row,i));
      return [lapSeconds(row?.LastLapTime?.Value),sectors.every(v=>v!=null)?sectors.reduce((a,b)=>a+b,0):null,lapSeconds(row?.BestLapTime?.Value)].find(v=>v>=35&&v<=400)||null;
    }
    function observeMapTiming(before,after,receipt) {
      for (const [key,row] of Object.entries(after.TimingData?.Lines||{})) {
        const old=before.TimingData?.Lines?.[key];
        if (!old||isRetired(row)) continue;
        const laps=Number(row.NumberOfLaps), prior=Number(old.NumberOfLaps);
        const lead=Number(row.Position)===1&&Number(after.LapCount?.CurrentLap)>Number(before.LapCount?.CurrentLap);
        if ((Number.isFinite(laps)&&Number.isFinite(prior)&&laps>prior)||lead) {
          mapAnchors.set(key,{at:receipt,phase:0}); continue;
        }
        for(let i=2;i>=0;i--) {
          const v=sectorTime(row,i);
          if(v!=null&&v!==sectorTime(old,i)) {
            const pace=lapPace(row), elapsed=Array.from({length:i+1},(_,j)=>sectorTime(row,j));
            const phase=i===2?0:pace&&elapsed.every(v=>v!=null)?Math.min(.95,elapsed.reduce((a,b)=>a+b,0)/pace):(i+1)/3;
            mapAnchors.set(key,{at:receipt,phase}); break;
          }
        }
      }
    }
    function gapSeconds(value) {
      const text=String(value??"").trim();
      return /^\+?\d+(?:\.\d+)?$/.test(text)?Number(text):null;
    }
    function estimatePhase(anchor,pace,now) {
      if(!anchor||!pace) return null;
      const elapsed=(now-anchor.at)/1000;
      return elapsed>=0&&elapsed<=pace*1.15?(anchor.phase+elapsed/pace)%1:null;
    }
    function estimatedDots(path,rows,dot) {
      const state=String(live.SessionStatus?.Status||"").toLowerCase();
      if (state!=="started" || immediate.SessionInfo?.Type!=="Race" || String(live.TrackStatus?.Status)==="5") return 0;
      const now=Date.now()-settings.delay*1000;
      const leader=Object.entries(rows).find(([,row])=>Number(row.Position)===1);
      const leadPace=lapPace(leader?.[1]), leadPhase=estimatePhase(mapAnchors.get(leader?.[0]),leadPace,now);
      let count=0; const length=path.getTotalLength();
      for (const [key,row] of Object.entries(rows)) {
        if(isRetired(row)||row.InPit===true||row.PitOut===true) continue;
        let phase=estimatePhase(mapAnchors.get(key),lapPace(row)||leadPace,now);
        const gap=gapSeconds(row.GapToLeader);
        if(phase==null&&leadPhase!=null&&gap!=null&&leadPace) phase=((leadPhase-gap/leadPace)%1+1)%1;
        if(phase==null) continue;
        const point=path.getPointAtLength(phase*length);
        dot(key,[point.x,point.y]); count++;
      }
      return count;
    }
    const circuitButton = byId("circuitLayout");
    const trackerStage = byId("trackerStage");
    function toggleTracker() {
      if (!trackerStage) return;
      const open = trackerStage.hidden;
      const panel = byId("flagPanel"), caption = byId("mapPositionLabel");
      trackerStage.hidden = !open;
      circuitButton.setAttribute("preserveAspectRatio", open ? "xMidYMin meet" : "xMidYMid meet");
      document.querySelector(".display").classList.toggle("tracker-open",open);
      if (open) trackerStage.append(circuitButton,caption);
      else {
        panel.prepend(circuitButton);
        panel.closest(".race").append(caption);
      }
      circuitButton.setAttribute("aria-expanded",String(open));
      circuitButton.setAttribute("aria-label",open ? "Return to timing table" : "Open driver tracker");
      renderCircuit(immediate.SessionInfo || {});
      circuitButton.focus({preventScroll:true});
    }
    circuitButton?.addEventListener("click",toggleTracker);
    circuitButton?.addEventListener("keydown",event=>{
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        toggleTracker();
      }
    });

    function drawDriverDots(path, group, geometry) {
      if (!group) return;
      group.replaceChildren();
      const label=byId("mapPositionLabel");
      if(label) label.textContent="";
      if (!ready || !path.getAttribute("d")) return;
      const drivers = live.DriverList || {}, rows = live.TimingData?.Lines || {};
      const expanded = trackerStage && !trackerStage.hidden;
      const dot = (key, point) => {
        if (!point || !point.every(Number.isFinite) || isRetired(rows[key])) return;
        if (rotateTracker) point = [-point[1],point[0]];
        const driver = drivers[key] || {};
        if (!/^[0-9a-f]{6}$/i.test(driver.TeamColour || "")) return;
        const el = document.createElementNS(svgNS,"circle");
        el.setAttribute("cx",point[0]); el.setAttribute("cy",point[1]); el.setAttribute("r",Number(rows[key]?.Position) === 1 ? "4.8" : "4");
        el.setAttribute("fill","#"+driver.TeamColour);
        if (Number(rows[key]?.Position) === 1) {
          el.style.filter = "brightness(1.55) drop-shadow(0 0 2px #" + driver.TeamColour + ")";
          el.style.stroke = "#fff";
        }
        const title = document.createElementNS(svgNS,"title"); title.textContent = driver.Tla || key;
        el.append(title); group.append(el);
        if (expanded) {
          const label = document.createElementNS(svgNS,"text");
          label.setAttribute("x",point[0]);
          label.setAttribute("y",point[1]);
          label.setAttribute("text-anchor","middle");
          label.setAttribute("dominant-baseline","central");
          label.textContent = driver.Tla || key;
          group.append(label);
        }
      };
      if (demoMode && path.getAttribute("d")) {
        const length = path.getTotalLength();
        Object.keys(drivers).forEach((key,i) => {
          const p = path.getPointAtLength(((i / Math.max(1,Object.keys(drivers).length) + (Date.now()-demoMapStarted)/90000)%1)*length);
          dot(key,[p.x,p.y]);
        });
        if(label) label.textContent="DEMO TRACK POSITIONS";
      } else if (geometry) {
        for (const [key,entry] of Object.entries(live.GPSPositions || {})) {
          const x = Number(entry.X), y = Number(entry.Y);
          if (entry.Status !== "OnTrack" || !Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0)) continue;
          dot(key,geometry.project(x,y));
        }
        if(label && group.childElementCount) label.textContent="GPS TRACK POSITIONS";
      }
      if(!demoMode && !group.childElementCount && picker.value==="F1") {
        estimatedDots(path,rows,dot);
        if (group.childElementCount && label) label.textContent = "ESTIMATED TRACK POSITIONS";
        else if (label && immediate.SessionInfo?.Type === "Race") label.textContent = "AWAITING POSITION DATA";
      }
    }

    let rotateTracker = false;
    let lastTrackPath = "", trackBounds;
    function fitTracker(svg,path,d) {
      const expanded = trackerStage && !trackerStage.hidden && d;
      let view = "0 0 160 100";
      rotateTracker = false;
      if (d) {
        if (lastTrackPath !== d) {
          trackBounds = path.getBBox();
          lastTrackPath = d;
        }
        const {x,y,width,height} = trackBounds;
        const pad = expanded ? 7 : 5;
        if (!expanded) {
          view = [x-pad,y-pad,width+2*pad,height+2*pad].join(" ");
        } else {
        const scale = (w,h) => Math.min(svg.clientWidth/(w+2*pad),window.innerHeight/(h+2*pad));
        rotateTracker = scale(height,width) > scale(width,height)*1.08;
        view = rotateTracker
          ? [-(y+height)-pad,x-5,height+2*pad,width+pad+5].join(" ")
          : [x-pad,y-5,width+2*pad,height+pad+5].join(" ");
        }
      }
      if (rotateTracker) path.setAttribute("transform","rotate(90)");
      else path.removeAttribute("transform");
      if (svg.getAttribute("viewBox") !== view) svg.setAttribute("viewBox",view);
    }

    let captionFrame = 0;
    function alignCompactCaption() {
      if (captionFrame) return;
      captionFrame = requestAnimationFrame(() => {
        captionFrame = 0;
        const caption = byId("mapPositionLabel");
        const section = document.querySelector(".race");
        if (caption.parentElement !== section) return;
        const lapBox = byId("lap").getBoundingClientRect();
        const captionY = lapBox.top + lapBox.height / 2 - section.getBoundingClientRect().top;
        section.style.setProperty("--lap-row-centre", captionY + "px");
        const svg = byId("circuitLayout");
        const height = svg.clientHeight;
        if (height) {
          const space = section.getBoundingClientRect().top + captionY - 7 - svg.getBoundingClientRect().top;
          section.style.setProperty("--compact-scale", Math.min(1, Math.max(.1,space / height)));
        }
      });
    }
    window.addEventListener("resize",alignCompactCaption);

    function renderCircuit(session) {
      const svg = byId("circuitLayout"), path = byId("circuitOutline"), title = byId("circuitTitle");
      if (!svg || !path || !title) return;
      const maps = window.raceCircuitLayouts || {};
      const feedMap = circuitMatch(session,maps,demoMode);
      const scheduledRace = document.querySelector('.race[data-section="sessions"]')?.dataset.scheduledRace;
      const scheduledMap = !demoMode && scheduledRace ? circuitMatch({Meeting:{Name:scheduledRace}},maps,false) : null;
      const map = scheduledMap || feedMap;
      const matchingFeed = !!feedMap && feedMap === map;
      if (!demoMode && matchingFeed && picker.value === "F1" && live.GPSPositions) loadGPSGeometry(session);
      const geometry = !demoMode && matchingFeed && picker.value === "F1" && live.GPSPositions && gpsGeometryKey === session.Meeting?.Circuit?.Key + '/' + Number(session.Season || String(session.StartDate || '').slice(0,4)) ? gpsGeometry : null;
      const d = geometry?.d || map?.d || "";
      if (path.getAttribute("d") !== d) path.setAttribute("d",d);
      title.textContent = map ? map.name + " — circuit outline" : "Circuit layout unavailable";
      if (d) svg.removeAttribute("hidden");
      else {
        svg.setAttribute("hidden","");
        if (trackerStage && !trackerStage.hidden) toggleTracker();
      }
      fitTracker(svg,path,d);
      drawDriverDots(path, byId("circuitDrivers"), geometry);
      alignCompactCaption();
    }

    function isRetired(timing) {
      return timing?.Retired === true || timing?.Retired === 1 || /^(true|1)$/i.test(String(timing?.Retired ?? ""));
    }

    const seenPitStops = new Map();
    const pendingPitStops = new Map();
    const pitStopFlashes = new Map();
    function stationarySeconds(value) {
      const text = String(value ?? "").trim();
      if (!text) return null;
      const parts = text.split(":");
      if (!parts.every(part=>/^\d+(?:\.\d+)?$/.test(part))) return null;
      const seconds = parts.reduce((total,part)=>total*60+Number(part),0);
      return seconds > 0 && Number.isFinite(seconds) ? seconds : null;
    }
    function observePitStops(data, baseline = false) {
      const records = [];
      function visit(node) {
        if (!node || typeof node !== "object") return;
        if (node.RacingNumber != null && node.PitStopTime != null) records.push(node);
        for (const value of Object.values(node)) if (value && typeof value === "object") visit(value);
      }
      visit(data);
      records.sort((a,b)=>(Number(a.Lap)||0)-(Number(b.Lap)||0) || String(a.Utc||"").localeCompare(String(b.Utc||"")));
      for (const record of records) {
        const duration = stationarySeconds(record.PitStopTime);
        if (duration == null) continue;
        const number = String(record.RacingNumber);
        const signature = [record.Lap,record.Utc,duration].join("/");
        let seen = seenPitStops.get(number);
        if (!seen) { seen = new Set(); seenPitStops.set(number,seen); }
        if (seen.has(signature)) continue;
        seen.add(signature);
        if (!baseline) pendingPitStops.set(number,duration);
      }
    }
    function clearPitTimes() {
      seenPitStops.clear(); pendingPitStops.clear(); pitStopFlashes.clear();
    }
    const radioSeen = new Set();
    const radioUntil = new Map();
    let latestRadioRecording = null;
    let radioTestAudio = null;
    let playingRadioNumber = null;
    const driverRecordings = new Map();
    function radioRecordingURL(record, session) {
      const path = String(record?.Path || "").trim();
      if (!path) return null;
      try {
        const base = new URL("https://livetiming.formula1.com/static/");
        const sessionPath = String(session?.Path || "").replace(/^\/+|\/+$/g,"");
        if (!sessionPath && !/^https:\/\/|^\/static\//i.test(path)) return null;
        const url = new URL(path, new URL(sessionPath ? sessionPath+"/" : "",base));
        if (url.origin !== base.origin || !url.pathname.startsWith("/static/") || !/\.mp3$/i.test(url.pathname)) return null;
        return url.href;
      } catch { return null; }
    }
    async function playRadioRecording(record) {
      const output = byId("radioTestResult");
      if (demoMode || picker.value !== "F1") { output.textContent = "Select live F1 to test radio."; return; }
      if (!record) { output.textContent = "No recording reference received yet. Reconnect and wait for the feed."; return; }
      const url = radioRecordingURL(record,immediate.SessionInfo);
      if (!url) { output.textContent = "Recording reference or session path unavailable."; return; }
      if (radioTestAudio) radioTestAudio.pause();
      playingRadioNumber = null;
      const number = String(record.RacingNumber);
      const player = radioTestAudio = new Audio(url);
      output.textContent = "Loading latest radio recording…";
      function finish(message) {
        if (radioTestAudio!==player) return;
        playingRadioNumber = null;
        output.textContent = message;
        render();
      }
      player.addEventListener("playing",()=>{
        if (radioTestAudio!==player) return;
        playingRadioNumber = number;
        output.textContent = "Playing car " + number + " radio.";
        render();
      });
      player.addEventListener("pause",()=>finish("Playback paused."));
      player.addEventListener("ended",()=>finish("Playback completed."));
      player.addEventListener("error",()=>finish("Audio unavailable or access denied."));
      try {
        await player.play();

      } catch {
        finish("Playback blocked or audio unavailable.");
      }
    }

    function testRadioPlayback() { return playRadioRecording(latestRadioRecording); }

    function observeRadio(data, baseline = false) {
      for (const item of Object.values(data?.Captures || {})) {
        if (item?.RacingNumber == null || !item.Utc) continue;
        if (!demoMode && item.Path && (!latestRadioRecording || String(item.Utc) >= String(latestRadioRecording.Utc))) latestRadioRecording = item;
        const number = String(item.RacingNumber);
        if (!demoMode && item.Path && (!driverRecordings.has(number) || String(item.Utc) >= String(driverRecordings.get(number).Utc))) driverRecordings.set(number,item);
        const signature = number + "/" + item.Utc;
        if (radioSeen.has(signature)) continue;
        radioSeen.add(signature);
        if (baseline) continue;
        raceDebug(demoMode ? "DEMO radio notification (simulated)" : "F1 radio notification applied after TV delay", {driver:number,utc:item.Utc,recordingReferencePresent:!!item.Path});
        radioUntil.set(number,Date.now()+10000);
        const connectionGeneration = generation;
        setTimeout(() => { if (connectionGeneration === generation) render(); },10000);
      }
    }

    function pitDisplay(timing, number) {
      const on = value => value === true || value === 1 || /^(true|1)$/i.test(String(value ?? ""));
      if (!isRetired(timing)) {
        if (on(timing.InPit)) return ["IN PIT","pit-in"];
        if (on(timing.PitOut)) return ["PIT OUT","pit-out"];
        if (pendingPitStops.has(number)) {
          pitStopFlashes.set(number,{duration:pendingPitStops.get(number),until:Date.now()+5000});
          pendingPitStops.delete(number);
          const currentGeneration = generation;
          setTimeout(() => { if (currentGeneration===generation) render(); },5000);
        }
        const flash = pitStopFlashes.get(number);
        if (flash && Date.now() < flash.until) return [flash.duration.toFixed(1)+"s","pit-duration"];
        if (flash) pitStopFlashes.delete(number);
      }
      return [pitStopCount(timing.NumberOfPitStops),""];
    }

    function pitStopCount(value) {
      if (value === null || value === undefined || String(value).trim() === "") return "0";
      const count = Number(value);
      return Number.isInteger(count) && count >= 0 ? String(count) : "—";
    }

    // Race position changes use the starting grid, never a mid-race snapshot.
    const startingGrids = new Map();
    const gridRequests = new Map();
    function gridFor(sessionKey) {
      if (!startingGrids.has(sessionKey)) {
        const grid = new Map();
        if (!demoMode) try {
          const saved = JSON.parse(localStorage.getItem("race-grid:" + sessionKey) || "{}");
          for (const [number, position] of Object.entries(saved)) {
            if (Number.isInteger(position) && position > 0) grid.set(number, position);
          }
        } catch {}
        startingGrids.set(sessionKey, grid);
      }
      return startingGrids.get(sessionKey);
    }
    function saveGrid(sessionKey, grid) {
      if (!demoMode) try {
        localStorage.setItem("race-grid:" + sessionKey, JSON.stringify(Object.fromEntries(grid)));
      } catch {}
    }
    const countryCodes = {BUL:"BG",BGR:"BG",PAR:"PY",PRY:"PY",CHI:"CL",CHL:"CL",GBR:"GB",UK:"GB",ENG:"GB",SCO:"GB",WAL:"GB",NLD:"NL",NED:"NL",MON:"MC",MCO:"MC",AUS:"AU",NZL:"NZ",FRA:"FR",ESP:"ES",SPA:"ES",ITA:"IT",GER:"DE",DEU:"DE",AUT:"AT",FIN:"FI",BRA:"BR",ARG:"AR",MEX:"MX",JPN:"JP",CHN:"CN",USA:"US",CAN:"CA",THA:"TH",BEL:"BE",CHE:"CH",SUI:"CH",SWE:"SE",NOR:"NO",DNK:"DK",DEN:"DK",IRL:"IE",IND:"IN",POR:"PT",PRT:"PT",POL:"PL",CZE:"CZ",HUN:"HU",EST:"EE",LVA:"LV",LTU:"LT",ROU:"RO",RSA:"ZA",ZAF:"ZA",ARE:"AE",UAE:"AE",SAU:"SA",QAT:"QA",BHR:"BH",KOR:"KR",MYS:"MY",MAS:"MY",IDN:"ID",ISR:"IL",TUR:"TR",RUS:"RU",UKR:"UA",COL:"CO",VEN:"VE",PER:"PE",PHL:"PH",HKG:"HK",SGP:"SG",CYP:"CY",GRE:"GR",GRC:"GR",SVK:"SK",SVN:"SI",CRO:"HR",HRV:"HR"};
    const countryNames = {british:"GB",english:"GB",scottish:"GB","UNITED KINGDOM":"GB",dutch:"NL",monégasque:"MC",monegasque:"MC",australian:"AU","new zealander":"NZ",french:"FR",spanish:"ES",italian:"IT",german:"DE",austrian:"AT",finnish:"FI",brazilian:"BR",argentine:"AR",argentinian:"AR",mexican:"MX",japanese:"JP",chinese:"CN",american:"US",canadian:"CA",thai:"TH",belgian:"BE",swiss:"CH",swedish:"SE",norwegian:"NO",danish:"DK",irish:"IE",indian:"IN",portuguese:"PT",polish:"PL",czech:"CZ",hungarian:"HU",estonian:"EE",malaysian:"MY",indonesian:"ID",colombian:"CO",turkish:"TR",emirati:"AE",saudi:"SA",qatari:"QA",bahraini:"BH","south african":"ZA",south_african:"ZA",bulgarian:"BG",paraguayan:"PY",chilean:"CL"};
    // Nationality fallback: F1 official 2026 standings, FIA F2 entry lists and driver profiles.
    const f1CountryFallback = {ANT:"IT",VER:"NL",RUS:"GB",HAM:"GB",NOR:"GB",LEC:"MC",PIA:"AU",HAD:"FR",LAW:"NZ",GAS:"FR",LIN:"GB",COL:"AR",BEA:"GB",BOR:"BR",HUL:"DE",SAI:"ES",OCO:"FR",ALO:"ES",ALB:"TH",TSU:"JP",HIR:"JP",STR:"CA",BOT:"FI",PER:"MX",CAM:"BR"};
    const f2CountryFallback = {
      camara:"BR",durksen:"PY",miyata:"JP",herta:"US",leon:"MX",tsolov:"BG",beganovic:"SE",bilinski:"PL",mini:"IT",goethe:"DE",montoya:"CO",boya:"ES",stenshorne:"NO",dunne:"IE",maini:"IN",inthraphuvasak:"TH",fittipaldi:"BR",shields:"GB",yamakoshi:"JP",villagomez:"MX","van hoepen":"NL",bennett:"GB",slater:"GB",lacorte:"IT",pino:"CL",ugochukwu:"US",varrone:"AR"
    };
    const f2CodeFallback = {CAM:"BR",DUR:"PY",MIY:"JP",HER:"US",LEO:"MX",TSO:"BG",BEG:"SE",BIL:"PL",MIN:"IT",GOE:"DE",MON:"CO",BOY:"ES",STE:"NO",DUN:"IE",MAI:"IN",INT:"TH",FIT:"BR",SHI:"GB",YAM:"JP",VIL:"MX",VHO:"NL",BEN:"GB",SLA:"GB",LAC:"IT",PIN:"CL",UGO:"US",VAR:"AR"};
    const nationalityDirectory = new Map();
    const nationalityRequests = new Map();
    function normalizeCountry(value) {
      const raw = String(value || "").trim();
      return countryCodes[raw.toUpperCase()] || countryNames[raw.toLowerCase()] || (/^[A-Z]{2}$/.test(raw.toUpperCase()) ? raw.toUpperCase() : "");
    }
    async function loadNationalityDirectory(session) {
      if (demoMode || picker.value !== "F1") return;
      const year = Number(session.Season || String(session.StartDate || "").slice(0,4)) || new Date().getUTCFullYear();
      if (nationalityDirectory.has(year) || Date.now()-(nationalityRequests.get(year)||0)<300000) return;
      nationalityRequests.set(year,Date.now());
      try {
        const response = await fetch("https://api.jolpi.ca/ergast/f1/"+year+"/drivers.json?limit=100",{signal:typeof AbortSignal.timeout==="function"?AbortSignal.timeout(8000):undefined});
        if (!response.ok) return;
        const data = await response.json();
        const list = data?.MRData?.DriverTable?.Drivers;
        if (!Array.isArray(list) || !list.length) return;
        const codes = new Map();
        for (const driver of list) {
          const country = normalizeCountry(driver.nationality);
          if (country && driver.code) codes.set(String(driver.code).toUpperCase(),country);
        }
        nationalityDirectory.set(year,codes);
        if (picker.value==="F1" && !demoMode) render();
      } catch {}
    }
    function fallbackCountry(driver, session) {
      if (demoMode) return "";
      const code = String(driver.Tla || "").toUpperCase();
      const year = Number(session.Season || String(session.StartDate || "").slice(0,4)) || new Date().getUTCFullYear();
      if (picker.value==="F1") return nationalityDirectory.get(year)?.get(code) || (year===2026 ? f1CountryFallback[code] : "") || "";
      if (year!==2026) return "";
      const name = String(driver.FullName || driver.Tla || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
      const matches = Object.keys(f2CountryFallback).filter(surname=>name===surname||name.endsWith(" "+surname));
      return (matches.length===1 ? f2CountryFallback[matches[0]] : f2CodeFallback[code]) || "";
    }
    function countryFlag(driver, session) {
      const raw = String(driver.CountryCode || driver.Nationality || driver.Country || "").trim();
      const code = normalizeCountry(raw) || fallbackCountry(driver,session);
      const label = span(code ? "" : "—", "driver-country");
      if (code) {
        const img = document.createElement("img");
        img.src = "https://flagcdn.com/" + code.toLowerCase() + ".svg";
        img.alt = code;
        img.addEventListener("error",()=>{label.textContent=code;},{once:true});
        label.append(img);
      }
      label.title = code || "Nationality unavailable";
      label.setAttribute("aria-label",label.title);
      return label;
    }

    function driverNumber(key) {
      return String(live.DriverList?.[key]?.RacingNumber || key);
    }
    async function loadStartingGrid(session, sessionKey) {
      if (demoMode || picker.value !== "F1" || !session.Meeting?.Key || !session.Key) return;
      const last = gridRequests.get(sessionKey) || 0;
      if (Date.now() - last < 120000) return;
      gridRequests.set(sessionKey, Date.now());
      try {
        const get = async (path, query) => {
          const response = await fetch("https://api.openf1.org/v1/" + path + "?" + new URLSearchParams(query), {
            signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(8000) : undefined
          });
          if (!response.ok) throw new Error("Grid source unavailable");
          return response.json();
        };
        const meetings = await get("sessions", {meeting_key: String(session.Meeting.Key)});
        const target = meetings.find(item => String(item.session_key) === String(session.Key) && item.session_type === "Race");
        if (!target) return;
        let rows = await get("starting_grid", {session_key: String(target.session_key)}).catch(() => []);
        if (!rows.length) {
          const qualifyingName = /sprint/i.test(target.session_name) ? "Sprint Qualifying" : "Qualifying";
          const qualifying = meetings.find(item => item.session_name === qualifyingName);
          if (qualifying) rows = await get("starting_grid", {session_key: String(qualifying.session_key)});
        }
        if (!Array.isArray(rows) || !rows.length) return;
        const grid = gridFor(sessionKey);
        for (const row of rows) {
          if (String(row.meeting_key) === String(session.Meeting.Key) && Number.isInteger(row.position) && row.position > 0 && row.driver_number != null) {
            grid.set(String(row.driver_number), row.position);
          }
        }
        saveGrid(sessionKey, grid);
        if (previousSession === sessionKey && !demoMode && picker.value === "F1") render();
      } catch (error) { console.debug("Starting grid unavailable", error); }
    }

    const preRaceGrids = new Map();
    const immediateRaceGrids = new Map();
    function renderPreRaceGrid(session, sessionKey, list) {
      let record = preRaceGrids.get(sessionKey);
      if (!record || ((!record.rows || record.provisional) && !record.pending && Date.now()-record.at>60000)) {
        record = {pending:true,at:Date.now()};
        preRaceGrids.set(sessionKey,record);
        (async () => {
          try {
            const meetings = await archiveRows("sessions?meeting_key="+encodeURIComponent(session.Meeting.Key));
            const target = meetings.find(x=>String(x.session_key)===String(session.Key)) || meetings.find(x=>x.session_type==="Race" && !/sprint/i.test(x.session_name));
            if (!target) throw Error("Race not found");
            const query = "?session_key="+target.session_key;
            let rows = await archiveRows("starting_grid"+query).catch(()=>[]);
            let provisional = !rows.length;
            const quali = meetings.find(x=>x.session_name===(/sprint/i.test(target.session_name)?"Sprint Qualifying":"Qualifying"));
            if (provisional && quali) rows = await archiveRows("session_result?session_key="+quali.session_key);
            const drivers = await archiveRows("drivers"+query).catch(()=>[]);
            record.rows = rows.filter(x=>Number(x.position)>0).sort((a,b)=>a.position-b.position);
            record.drivers = drivers;
            record.provisional = provisional;
            if (!record.rows.length) record.rows=null;
          } catch {} finally {
            record.pending=false;
            if (picker.value==="F1") render();
          }
        })();
      }
      const fallback=immediateRaceGrids.get(sessionKey);
      const fromLive=!record.rows && !!fallback;
      if(fromLive) record={...record,...fallback,provisional:true};
      const label = span(record.rows ? (fromLive ? "PROVISIONAL GRID — LIVE PRE-RACE ORDER" : record.provisional ? "PROVISIONAL GRID — QUALIFYING ORDER" : "STARTING GRID") : record.pending ? "Loading starting grid…" : "Starting grid unavailable — awaiting live timing");
      label.style.cssText="display:block;text-align:center;padding:10px;font-weight:bold";
      if (!record.rows) list.append(label);
      else list.title=label.textContent;
      if (!record.rows) return false;
      const drivers=new Map(record.drivers.map(d=>[String(d.driver_number),d]));
      for(const item of record.rows.slice(0,Number(settings.drivers)===99?99:Number(settings.drivers))) {
        const d=drivers.get(String(item.driver_number))||{};
        const local=Object.values(live.DriverList||{}).find(x=>String(x.RacingNumber)===String(item.driver_number))||{};
        const driver={Tla:d.name_acronym,TeamName:d.team_name,TeamColour:d.team_colour,CountryCode:d.country_code,RacingNumber:item.driver_number,...local};
        const row=document.createElement("div"); row.className="driver";
        const name=span(driver.Tla||"—","driver-code");
        if (/^[0-9a-f]{6}$/i.test(driver.TeamColour||"")) name.style.color="#"+driver.TeamColour;
        const tyre=span("","tyre-cell"); tyre.append(span("—","tyre"));
        row.append(span(item.position,"position-cell"),span("—","position-change"),teamLogoCell(driver,picker.value,session.Season),span(item.driver_number,"car-number"),countryFlag(driver,session),name,span("","radio-cell"),tyre,span("—","pit-count"),span("—","gap-time"),span("—","lap-time"),span("—","gap-time last-lap-delta"),span("—","lap-time"));
        list.append(row);
      }
      return true;
    }

    function render() {
      const session = immediate.SessionInfo || {};
      if (ready && Object.values(live.DriverList || {}).some(driver=>!normalizeCountry(driver.CountryCode || driver.Nationality || driver.Country))) loadNationalityDirectory(session);
      renderCircuit(session);
      saveFinalTiming(session);
      const race = session.Type === "Race" || (picker.value !== "F1" && /sprint|feature|race/i.test(session.Name || ""));
      const state = live.SessionStatus?.Status;
      const ended = /^(finished|finalised|ends|ended)$/i.test(String(state || ""));
      const title = picker.value + " TIMING";
      const phase = racePhase(demoMode ? "F1" : picker.value, race, state, String(live.TrackStatus?.Status || ""));
      const sessionKey = [demoMode ? "DEMO" : picker.value, session.Season || session.StartDate || session.Meeting?.Key, session.Meeting?.Key, session.Key].join("/");
      if (ready && (session.Key != null || session.Meeting?.Key != null) && previousSession !== sessionKey) {
        previousSession = sessionKey;
        positions.clear();
        changes.clear();
      }

      if (byId("currentSession") && byId("currentStatus") && byId("raceName")) {
        if (byId("currentVenue")) byId("currentVenue").textContent = session.Meeting?.Name || session.Meeting?.Location || "";
        byId("currentSession").textContent = session.Name || session.Type || "";
        byId("currentStatus").textContent = ended ? "SESSION ENDED" : phase.status === "RACE UNDERWAY" ? "" : phase.status || state?.toUpperCase() || "";
        byId("raceName").textContent = session.Meeting?.Name || title;
      } else {
        const headerStatus = document.querySelector("header small");
        if (headerStatus) headerStatus.textContent = ended ? "SESSION ENDED" : title;
        const heading = document.querySelector(".race h2");
        if (heading) heading.textContent = [session.Meeting?.Name, session.Name].filter(Boolean).join(" — ") || title;
      }
      const laps = live.LapCount || {};
      byId("lap").textContent = race && laps.CurrentLap != null
        ? `LAP ${laps.CurrentLap}/${laps.TotalLaps || (picker.value === "F2" && schedule.some(e => e.race === "Abu Dhabi" && new Date(e.start).getUTCFullYear() === 2026 && Math.abs(Date.now()-e.start)<86400000 && sessionIdentity(e.name)===sessionIdentity(session.Name)) ? ({sprint:23,feature:33}[sessionIdentity(session.Name)] || "—") : "—")}`
        : live.ExtrapolatedClock?.Remaining || "";
      updateClock();

      const flag = ended ? ["SESSION ENDED", "#242830", "#ffffff"]
        : flags[live.TrackStatus?.Status] || ["AWAITING TRACK STATUS", "#242830", "#aaaaaa"];
      byId("flag").classList.toggle("session-ended", ended);
      byId("flag").textContent = (phase.flag || flag[0]) === "GREEN" ? "\u00a0" : (phase.flag || flag[0]);
      byId("flag").style.background = flag[2];
      byId("flag").style.color = "#000";
      let cautionEnding = false;
      if (byId("flagPanel") && byId("flagPanelStatus")) {
        const [background, , label] = flagAppearance(ready, ended, live.TrackStatus, phase.flag || flag[0]);
        if (label === "FORMATION LAP") {
          byId("flag").style.background = "#83cfff";

        }
        if (label === "TRACK CLOSED") byId("flag").style.background = "#ff6666";
        byId("flagPanelStatus").textContent = label;
        const trackColour = label === "SLIPPERY SURFACE" ? "#ffdb00"
          : ["#35d05b", "#ffdb00", "#e31b23", "#83cfff"].includes(background) ? background : "#ffffff";
        byId("circuitLayout").style.color = trackColour;
        cautionEnding = ["SAFETY CAR ENDING", "VSC ENDING"].includes(label);
        byId("circuitOutline").classList.toggle("caution-ending", cautionEnding);
        byId("flagPanelStatus").style.color = trackColour;
        if (["SAFETY CAR ENDING", "VSC ENDING", "SLIPPERY SURFACE", "TRACK CLOSED"].includes(label)) {
          byId("flag").textContent = label;
        }
      }

      const pitLabels = ready && !ended ? pitAccessLabels(live.TrackStatus?.Message, live.RaceControlMessages?.Messages, race && /^(started|running|resumed)$/i.test(String(state||""))) : [];
      byId("flag").classList.toggle("caution-ending", !ended && cautionEnding);
      if (ended) byId("flag").replaceChildren(span("SESSION ENDED","session-ended-label"));
      if (pitLabels.length && !cautionEnding) {
        const bar = byId("flag");
        bar.replaceChildren();
        pitLabels.forEach((label,index) => {
          if (index) bar.append(" · ");
          bar.append(span(label, label.endsWith(" CLOSED") ? "pit-closed" : ""));
        });
      }
      const incidentDrivers = renderIncident(ended);
      document.querySelector(".display").classList.toggle("race-timing", race);
      const shortHeadings = {"POS":"POS","±":"±","TEAM":"TM","NO.":"#","CTRY":"CTY","DRIVER":"DRV","TYRE":"TYR","PITS":"PIT","GAP":"GAP","LAST LAP":"LAST","LAP Δ":"ΔLAP","BEST LAP":"BEST"};
      const headings = race ? ["POS", "±", "TEAM", "NO.", "CTRY", "DRIVER", "", "TYRE", "PITS", "GAP", "LAST LAP", "LAP Δ", "BEST LAP"] : ["POS", "±", "TEAM", "NO.", "CTRY", "DRIVER", "", "TYRE", "PITS", "BEST LAP", "GAP"];
      document.querySelector(".headings").replaceChildren(...headings.map(label => {
        const cell = span(label);
        if (label) { cell.dataset.short = shortHeadings[label] || label; cell.setAttribute("aria-label",label); }
        if (label === "") {
          cell.className = "radio-heading";
          cell.setAttribute("aria-label","Team radio");
          cell.append(span("", "radio-mic"));
        }
        if (label === "LAP Δ") cell.title = "Last lap difference to the leader";
        return cell;
      }));
      byId("trackTemp").textContent = String(immediate.WeatherData?.TrackTemp ?? "").trim() ? `TRACK ${immediate.WeatherData.TrackTemp}°C` : "";
      byId("airTemp").textContent = String(immediate.WeatherData?.AirTemp ?? "").trim() ? `AIR ${immediate.WeatherData.AirTemp}°C` : "";
      byId("delayStatus").textContent = settings.delay ? `DELAY ${settings.delay}s` : "DELAY OFF";

      const list = byId("drivers");
      list.replaceChildren();
      const ranked = Object.entries(live.TimingData?.Lines || {})
        .filter(([, row]) => Number(row?.Position) > 0)
        .sort((a, b) => Number(a[1].Position) - Number(b[1].Position));

      list.removeAttribute('title');
      const preGrid = !demoMode && picker.value === "F1" && race && session.Meeting?.Key && session.Key && !ended && (phase.status === "PRE-RACE" || phase.status === "FORMATION LAP" || (Number.isFinite(currentSessionStart(session)) && Date.now() < currentSessionStart(session)+settings.delay*1000 && !/^(started|running|resumed)$/i.test(String(state||""))));
      if (preGrid) {
        if (document.querySelector('.headings')) document.querySelector('.headings').style.display='';
        if (renderPreRaceGrid(session,sessionKey,list)) { if (!ready) byId("flag").textContent="PRE-RACE"; return; }
        if (ranked.length) list.title='Provisional grid — live pre-race order';
      }
      if (document.querySelector('.headings')) document.querySelector('.headings').style.display='';
      if (!ready || !ranked.length) {
        const seconds = Math.max(0, Math.ceil(
          (snapshotTime + settings.delay * 1000 - Date.now()) / 1000
        ));
        if (!cautionEnding && !ended && !pitLabels.length && !(ready && phase.flag === "FORMATION LAP")) byId("flag").textContent = !ready && snapshotTime !== null ? "AWAITING TIMING DATA — " + seconds + "s" : "AWAITING TIMING DATA";
        const slotCount = Number(settings.drivers) === 99 ? (ranked.length || 22) : Number(settings.drivers);
        for (let i = 1; i <= slotCount; i++) {
          const row = document.createElement("div");
          row.className = "driver";
          row.append(span(i, "position-cell"), span("—", "position-change"), span("—", "team-logo"), span("—", "car-number"), span("—", "driver-country"), span("—"), span("", "radio-cell"), span("—", "tyre-cell"), span("—", "pit-count"));
          if (race) row.append(span("—", "gap-time"), span("—", "lap-time"));
          if (race) row.append(span("—", "gap-time"), span("—", "lap-time"));
          else row.append(span("—", "lap-time"), span("—", "gap-time"));
          list.append(row);
        }
        return;
      }

      const grid = race ? gridFor(sessionKey) : null;
      if (race) {
        const preRace = /^(formationlap|formation|inactive|notstarted|prestart)$/i.test(String(state || "").replace(/[\s_-]/g, ""));
        const lap = Number(live.LapCount?.CurrentLap ?? live.LapCount?.CompletedLaps ?? NaN);
        if (demoMode || (preRace && (lap === 0 || /^(formationlap|formation)$/i.test(String(state || "").replace(/[\s_-]/g, ""))))) {
          let updated = false;
          for (const [key, timing] of ranked) {
            const number = driverNumber(key);
            if (!grid.has(number)) {
              grid.set(number, demoMode ? Number(key.split("-")[1]) + 1 : Number(timing.Position));
              updated = true;
            }
          }
          if (updated) saveGrid(sessionKey, grid);
        }
        loadStartingGrid(session, sessionKey);
      }

      const leaderLastLap = ranked.find(([, row]) => Number(row.Position) === 1)?.[1]?.LastLapTime?.Value;
      const times = ranked.map(([, row]) => lapSeconds(row.BestLapTime?.Value))
        .filter(time => time > 0);
      const fastest = times.length ? Math.min(...times) : null;
      const now = Date.now();

      ranked.forEach(([key, timing], index) => {
        const pos = Number(timing.Position);
        if (!race && !positions.has(key)) positions.set(key, pos);
        const start = race ? grid.get(driverNumber(key)) : positions.get(key);
        const delta = start == null ? null : start - pos;
        if (index >= settings.drivers) return;

        const row = document.createElement("div");
        const retired = race && isRetired(timing);
        row.className = retired ? "driver retired-driver" : "driver";
        if (incidentDrivers.has(key)) row.classList.add("incident-driver");
        const position = span("", "position-cell");
        position.append(span(pos));
        const positionChange = span(delta == null ? "—" : "0", "position-change");
        positionChange.title = race ? (start == null ? "Starting grid unavailable" : "Starting position: " + start) : "Net position change since first observed position";
        const move = delta != null && delta !== 0 ? {up:delta>0,delta} : null;
        if (move) {
          const arrow = span((move.up ? "▲\u200a" : "▼\u200a") + Math.abs(move.delta),
            "position-arrow position-" + (move.up ? "up" : "down"));
          arrow.title = `${Math.abs(move.delta)} position${Math.abs(move.delta) === 1 ? "" : "s"} ${move.up ? "gained" : "lost"}`;
          positionChange.replaceChildren(arrow);
        }

        const driver = live.DriverList?.[key] || {};
        const name = span(driver.Tla || key, "driver-code");
        const number = driverNumber(key);
        const isPlaying = playingRadioNumber === number;
        const radioActive = isPlaying || (radioUntil.get(number) || 0) > Date.now();
        const hasRecording = driverRecordings.has(number);
        const radioButton = document.createElement("button");
        radioButton.type = "button";
        radioButton.className = "radio-button" + (isPlaying ? " radio-playing" : "");
        radioButton.title = isPlaying ? "Playing team radio" : radioActive ? "Recent team radio notification" : hasRecording ? "Radio recording available — tap to play" : "No radio recording available";
        radioButton.setAttribute("aria-label",radioButton.title + " for " + (driver.Tla || number));
        radioButton.setAttribute("aria-pressed",String(isPlaying));
        const mic = span("", "radio-mic" + (radioActive ? " radio-active" : hasRecording ? " radio-available" : ""));
        radioButton.disabled = !hasRecording && !isPlaying;
        radioButton.append(mic);
        radioButton.onclick = () => {
          if (isPlaying && radioTestAudio) radioTestAudio.pause();
          else if (driverRecordings.has(number)) playRadioRecording(driverRecordings.get(number));
        };
        name.style.color = /^[0-9a-f]{6}$/i.test(driver.TeamColour || "")
          ? "#" + driver.TeamColour : "#ffffff";

        const stints = Object.entries(live.TimingAppData?.Lines?.[key]?.Stints || {});
        const stint = stints.sort((a, b) => Number(b[0]) - Number(a[0]))
          .find(([, s]) => s?.Compound)?.[1];
        const compound = stint?.Compound || "";
        const tyreCell = span("", "tyre-cell");
        const tyre = span(stint?.TotalLaps ?? "—", "tyre");
        tyre.title = compound ? compound + " — " + (stint?.TotalLaps ?? "unknown") + " laps" : "Tyre data unavailable";
        tyre.style.borderColor = colours[compound] || "#555555";
        tyreCell.append(tyre);

        const best = timing.BestLapTime?.Value;
        const secs = lapSeconds(best);
        const lap = span(best || "—", "lap-time");
        if (fastest !== null && secs === fastest) lap.classList.add("fastest-lap");

        let gap = "—";
        if (race) gap = preGrid ? "—" : pos === 1 ? "LEADER" : timing.GapToLeader || "—";
        else if (fastest !== null && secs > fastest) gap = "+" + (secs - fastest).toFixed(3);

        const [pitText,pitClass] = pitDisplay(timing, driverNumber(key));
        const pitCell = span(pitText, "pit-count " + pitClass);
        pitCell.title = "Pit stops: " + pitStopCount(timing.NumberOfPitStops);
        row.append(position, positionChange, teamLogoCell(driver,picker.value,session.Season), span(driver.RacingNumber || (/^\d+$/.test(key) ? key : "—"),"car-number"), countryFlag(driver,session), name, radioButton, tyreCell, pitCell);
        if (race) row.append(span(gap, "gap-time"), span(retired ? (ended ? "DNF" : "OUT") : timing.LastLapTime?.Value || "—", retired ? "lap-time retired-status" : "lap-time"));
        if (race) {
          const delta = retired ? "—" : lastLapDelta(timing.LastLapTime?.Value, leaderLastLap, pos === 1);
          const cell = span(delta, "gap-time last-lap-delta");
          if (delta.startsWith("−")) cell.classList.add("position-up");
          else if (delta.startsWith("+") && delta !== "+0.000") cell.classList.add("position-down");
          row.append(cell);
        }
        row.append(lap);
        if (!race) row.append(span(gap, "gap-time"));
        list.append(row);
      });
    }

    function failed(id, message) {
      if (id !== generation || disconnected) return;
      disconnected = true;
      clearTimeout(pollTimer);
      raceDebug("Timing connection error", message);
      status(settings.autoReconnect ? "Retrying timing in 15s" : "Timing unavailable", "orange");
      if (settings.autoReconnect) retryTimer = setTimeout(() => connect(true), 15000);
    }

    function connectF1(id) {
      const ws = new WebSocket("wss://livetiming.formula1.com/signalrcore");
      socket = ws;
      function send(msg) {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg) + "\x1e");
      }
      ws.onopen = () => send({ protocol: "json", version: 1 });
      ws.onmessage = event => {
        if (id !== generation) return;
        lastFeedActivity = Date.now();
        for (const raw of event.data.split("\x1e")) {
          if (!raw.trim()) continue;
          try {
            const msg = JSON.parse(raw);
            if (!Object.keys(msg).length) {
              status("Connected — subscribing", "orange");
              send({ type: 1, invocationId: "1", target: "Subscribe", arguments: [channels] });
            } else if (msg.type === 3 && msg.invocationId === "1") {
              if (msg.error) {
                failed(id, msg.error);
                return;
              }
              queue("__snapshot", msg.result || {});
              status("Connected to F1 timing", "#65f69a");
              processBuffer();
              send({ type: 1, invocationId: "2", target: "Subscribe", arguments: [["Position.z"]] });
              send({ type: 1, invocationId: "3", target: "Subscribe", arguments: [["PitStopSeries"]] });
              send({ type: 1, invocationId: "4", target: "Subscribe", arguments: [["TeamRadio"]] });
            } else if (msg.type === 3 && msg.invocationId === "2") {
              if (!msg.error && msg.result?.["Position.z"]) queueGPS(msg.result["Position.z"],id);
            } else if (msg.type === 3 && msg.invocationId === "3") {
              if (!msg.error && msg.result?.PitStopSeries) queue("__pitSnapshot",msg.result.PitStopSeries);
            } else if (msg.type === 3 && msg.invocationId === "4") {
              const radio = msg.result?.TeamRadio;
              raceDebug("F1 radio subscription", {
                status: msg.error ? "Rejected" : radio ? "Feed returned" : "Acknowledged; no radio data returned",
                error: msg.error || undefined,
                captures: Object.keys(radio?.Captures || {}).length
              });
              if (!msg.error && radio) queue("__radioSnapshot",radio);
            } else if (msg.type === 1) {
              const [channel, data] = msg.arguments || [];
              if (channel === "Position.z" && data) queueGPS(data,id);
              else if ((channels.includes(channel) || channel === "PitStopSeries" || channel === "TeamRadio") && data) {
                if (channel === "TeamRadio") raceDebug("F1 radio packet received", {
                  captures: Object.keys(data.Captures || {}).length,
                  fields: Object.keys(data)
                });
                queue(channel, data);
              }
            } else if (msg.type === 6) {
              send({ type: 6 });
            }
          } catch (error) {
            console.log("F1 message error", error);
          }
        }
      };
      ws.onerror = () => failed(id, "F1 connection error");
      ws.onclose = () => failed(id, "F1 disconnected");
    }

    async function connectJuniorSeries(id) {
      const series = picker.value;
      try {
        if (!window.jQuery?.hubConnection) throw new Error(series + " timing library unavailable");
        const conn = jQuery.hubConnection("https://ltss.fiaformula2.com/streaming",
          { useDefaultPath: false });
        f2 = conn;
        const hub = conn.createHubProxy("Streaming");
      hub.on("datafeed", (...args) => raceDebug(series + " push", args));
        conn.disconnected(() => failed(id, series + " disconnected"));
        await conn.start({ withCredentials: false });

        async function refresh() {
          if (id !== generation || disconnected) return;
          try {
           const snapshot = await hub.invoke("GetData2", series, ["data", "statsfeed", "weatherfeed", "sessionfeed", "trackfeed", "commentaryfeed", "timefeed", "racedetailsfeed"]);
            if (id !== generation || disconnected) return;
            raceDebug(series + " snapshot", snapshot);
            const data = snapshot?.data;
            if (!data?.[2]) throw new Error("No timing rows received");

            const session = data[1]?.Session || "";
            const drivers = {};
            const lines = {};
            for (const row of Object.values(data[2])) {
              const driver = row?.driver;
              const name = driver?.TLA || driver?.BroadcastName || driver?.FullName;
              if (!name || !(Number(row.Number) > 0)) continue;
              const key = series + "-" + (driver.FullName || name);
              drivers[key] = { Tla: name, RacingNumber: driver.RacingNumber, TeamName: driver.TeamName, FullName:driver.FullName || name, CountryCode: driver.CountryCode || driver.Nationality || driver.Country };
              const stats = snapshot.statsfeed?.[1];
const driverStats = Object.values(stats?.lines || stats || {}).find(stat =>
  driver.RacingNumber != null &&
  String(stat?.driver?.RacingNumber) === String(driver.RacingNumber)
);

lines[key] = {
  Position: Number(row.Number),
  Retired: [row.last?.Value, row.gap?.Value].some(value => /^(DNF|RETIRED|OUT)$/i.test(String(value ?? "").trim())),
  GapToLeader: row.gap?.Value,
  NumberOfPitStops: row.pits?.Value === "" ? 0 : row.pits?.Value,
  LastLapTime: { Value: row.last?.Value || "" },
  BestLapTime: { Value: driverStats?.PersonalBestLapTime?.Value || "" }
};
            }
            queue("__snapshot", {
              SessionInfo: { Key: session, Name: snapshot.racedetailsfeed?.[1]?.Session || session, Type: session, Season: snapshot.racedetailsfeed?.[1]?.Season,
                Meeting: { Key: snapshot.racedetailsfeed?.[1]?.Round || series, Name: snapshot.racedetailsfeed?.[1]?.Race || (series === "F3" ? "Formula 3" : "Formula 2") } },
WeatherData: { TrackTemp: snapshot.weatherfeed?.[1]?.tracktemp, AirTemp: snapshot.weatherfeed?.[1]?.airtemp },
TrackStatus: { Status: String(snapshot.trackfeed?.[1]?.Value || ""), Message: snapshot.trackfeed?.[1]?.Message },
SessionStatus: { Status: snapshot.sessionfeed?.[1]?.Value },
ExtrapolatedClock: { Remaining: snapshot.timefeed?.[2], Extrapolating: false },
              LapCount: (() => {
                const completed = Math.max(0, ...Object.values(data[2]).map(row => Number(row?.laps?.Value)).filter(Number.isFinite));
                const details = snapshot.racedetailsfeed?.[1] || {};
                const name = details.Session || session;
                // FIA 2026 Yas Marina event visa, Appendix 1, section 6.
                const venue = String(details.Race || "");
                const abuDhabi2026 = series === "F2" && /abu dhabi|yas marina/i.test(venue) && String(details.Season || new Date().getUTCFullYear()) === "2026";
                const scheduledEntry = schedule.filter(e => e.start <= Date.now() && e.start > Date.now()-86400000 && sessionIdentity(e.name) === sessionIdentity(name)).sort((a,b)=>b.start-a.start)[0];
                const scheduledAbuDhabi = series === "F2" && scheduledEntry?.race === "Abu Dhabi" && new Date(scheduledEntry.start).getUTCFullYear() === 2026;
                const scheduledTotal = (abuDhabi2026 || scheduledAbuDhabi) ? ({sprint:23,feature:33}[sessionIdentity(name)]) : undefined;
                const total = Number(details.TotalLaps || details.RaceLaps) || scheduledTotal || Number(details.Laps) || undefined;
                const racing = /sprint|feature|race/i.test(name);
                const finished = /finished|finalised|ended|ends/i.test(String(snapshot.sessionfeed?.[1]?.Value || ""));
                return {CompletedLaps:completed, ...(racing ? {CurrentLap: finished ? completed : Math.min(total || Infinity, completed+1),TotalLaps:total} : {})};
              })(),
              DriverList: drivers,
              TimingData: { Lines: lines }
            });
            status("Connected to " + series + " timing", "#65f69a");
            processBuffer();
            pollTimer = setTimeout(refresh, 10000);
          } catch (error) {
            failed(id, series + ": " + (error?.message || error));
          }
        }
        await refresh();
      } catch (error) {
        failed(id, series + ": " + (error?.message || error));
      }
    }

    // Local sample data only: no real timing connection is used in demo mode.
    function startDemo(id) {
      demoMapStarted = Date.now();
      const maps = window.raceCircuitLayouts || {};
      const season = scheduleFallback[picker.value.toLowerCase()] || scheduleFallback.f1;
      const demoCircuits = season.map(event => {
        const firstDate = Object.values(event.sessions).sort()[0] || "";
        let name = event.name;
        if (name === "USA" && firstDate.includes("-05-")) name = "Miami";
        if (name === "Spanish" && firstDate.includes("-06-")) name = "Barcelona";
        if (/Malaysia/i.test(name)) name = "Sepang";
        const layout = circuitMatch({Meeting:{Name:name}},maps,false);
        return layout ? {id:Object.keys(maps).find(key=>maps[key]===layout),name:layout.name,location:layout.location} : null;
      }).filter(Boolean);
      const stages = [
        ["Inactive","1",""], ["FormationLap","1",""], ["Started","1",""],
        ["Started","2",""], ["Started","4",""], ["Started","4","Safety Car Ending"], ["Started","6",""],
        ["Started","7",""], ["Started","2","Slippery surface"], ["Aborted","5",""],
        ["Inactive","5","Track closed"], ["Inactive","1","Pit exit open"], ["Inactive","1","Pit exit closed"], ["Started","1","Pit entry closed"], ["Started","1","Pit entry open"], ["Finished","1",""]
      ];
      let tick = 0;
      demoNextStart = Date.now() + 300000;
      const demoTeamColours = ["80A8FF","3861DC","16946F","50DFCF","FF4646","FF922B","EC87CB","F2F2F2","B9E545","42B6F5","B19DD6"];
      const compounds = ["SOFT","MEDIUM","HARD","INTERMEDIATE","WET"];
      function step() {
        if (!demoMode || id !== generation) return;
        const [state, track, message] = stages[tick % stages.length];
        const circuit = demoCircuits[tick % demoCircuits.length] || {id:"qa-2004",name:"Qatar",location:"Lusail"};
        const drivers = {}, lines = {}, tyres = {};
        for (let i = 0; i < 22; i++) {
          const key = "demo-" + i, pos = i === 0 ? 1 : 2 + (i - 1 + tick) % 21;
          drivers[key] = {Tla:"D" + String(i+1).padStart(2,"0"),TeamName:picker.value === "F1" ? f1LogoTeams[i%f1LogoTeams.length] : Object.keys(f2Logos)[i%11],RacingNumber:String(i+1),CountryCode:["GBR","NED","FRA","ITA","ESP","AUS","JPN","FIN","MON","BRA","GER"][i%11],TeamColour:demoTeamColours[i % demoTeamColours.length]};
          lines[key] = {Position:pos,InPit:i === 0 && tick%6===2,PitOut:i === 0 && tick%6===3,Retired:tick >= 2 && i === 21,NumberOfPitStops:Math.min(3,Math.floor((tick+i%4)/4)),GapToLeader:pos===1?"":("+"+((pos-1)*1.43).toFixed(3)),LastLapTime:{Value:"1:"+String(20+(i+tick)%8)+"."+String((i*137+tick*43)%1000).padStart(3,"0")},BestLapTime:{Value:"1:"+String(19+i%5)+"."+String((i*97)%1000).padStart(3,"0")}};
          tyres[key] = {Stints:[{Compound:compounds[i%5],TotalLaps:3+(tick+i)%20}]};
        }
        immediate = {SessionInfo:{Key:"demo-race",Name:"Demo Race",Type:"Race",Meeting:{Key:"demo",Name:circuit.name,Location:circuit.location,DemoCircuit:circuit.id}},WeatherData:{TrackTemp:33.5,AirTemp:26.2}};
        live = {DriverList:drivers,TimingData:{Lines:lines},TimingAppData:{Lines:tyres},LapCount:{CurrentLap:Math.min(57,tick+1),TotalLaps:57},SessionStatus:{Status:state},TrackStatus:{Status:track,Message:message}};
        const examples = ["", "CAR 2 (D02) AND CAR 3 (D03) INCIDENT NOTED", "CAR 4 (D04) UNDER INVESTIGATION", "CAR 2 (D02) - 5 SECOND TIME PENALTY", "DEBRIS AT TURN 4", "CAR 3 (D03) - NO FURTHER ACTION"];
        const example = examples[tick % examples.length];
        live.RaceControlMessages = {Messages:example ? [{Message:example,Utc:new Date().toISOString()}] : []};
        if (tick%3===1) observeRadio({Captures:[{RacingNumber:"1",Utc:new Date().toISOString()}]});
        if (tick%6===4) observePitStops([{RacingNumber:"1",Lap:tick+1,PitStopTime:2.4+(tick%3)/10}]);
        ready = true;
        if (demoNextStart <= Date.now()) demoNextStart = Date.now()+300000;
        render(); updateNextSession();
        status("DEMO MODE — no live data","#ffda44");
        tick++;
        demoTimer = setTimeout(step,10000);
      }
      step();
    }

    function connect(preserve = false) {
      preserve = preserve === true && !demoMode;
      const id = ++generation;
      clearTimeout(demoTimer);
      clearTimeout(retryTimer);
      clearTimeout(pollTimer);
      socket?.close();
      f2?.stop();
      socket = null;
      f2 = null;
      disconnected = false;
      lastFeedActivity = Date.now();
      if (!preserve) {
      buffer = [];
      live = {};
      gpsGeometry = null; gpsGeometryKey = ""; gpsAttempt = 0;
      mapAnchors.clear();
      clearPitTimes();
      radioSeen.clear(); radioUntil.clear(); driverRecordings.clear(); latestRadioRecording = null; playingRadioNumber = null;
      if (radioTestAudio) radioTestAudio.pause();
      radioTestAudio = null;
      byId("radioTestResult").textContent = "";
      immediate = {};
      ready = false;
      if (byId("nextCountdown")) byId("nextCountdown").textContent = "";
      snapshotTime = null;
      }
      // Retain the reference across reconnects; render resets it for a different session.
      if (!preserve) render();
      if (demoMode) { startDemo(id); return; }
      status(`${preserve ? 'Reconnecting to' : 'Connecting to'} ${picker.value}…`, "orange");
      if (picker.value !== "F1") connectJuniorSeries(id);
      else connectF1(id);
    }

    const demoToggle = byId("demoToggle");
    if (demoToggle) {
      demoToggle.checked = false;
      demoToggle.addEventListener("change", () => { demoMode = demoToggle.checked; connect(); if (!demoMode) loadSchedule(); });
    }
    function resumeTiming() {
      if (document.hidden || demoMode || !settings.autoReconnect) return;
      const now = Date.now();
      if (now-lastResumeCheck < 1000) return;
      lastResumeCheck = now;
      const away = hiddenAt ? now-hiddenAt : 0;
      hiddenAt = 0;
      if (disconnected || (picker.value === "F1" && socket && socket.readyState >= 2)) {
        clearTimeout(retryTimer);
        connect(true);
        return;
      }
      processBuffer();
      if (away > 20000 && now-lastFeedActivity > 20000) {
        const id = generation;
        setTimeout(() => {
          if (!document.hidden && id === generation && (disconnected || Date.now()-lastFeedActivity > 25000)) connect(true);
        }, 1500);
      }
    }
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) hiddenAt = Date.now();
      else resumeTiming();
    });
    window.addEventListener("pageshow", resumeTiming);
    window.addEventListener("online", resumeTiming);
    window.connectLive = connect;
    picker.addEventListener("change", () => {
      const page = byId("sessionStrip").querySelector(".weekend-page.is-selected");
      if (page) weekendBeforeSeriesSwitch = {
        week:page.dataset.week, weekendEnd:page.dataset.weekendEnd
      };
      closeResults();
      loadSchedule();
      connect();
    });
    setInterval(updateNextSession, 1000);
    setInterval(() => { if (demoMode && ready) renderCircuit(immediate.SessionInfo || {}); }, 100);
    setInterval(loadSchedule, 15 * 60 * 1000);
    loadSchedule();

    function setDelay(value) {
      settings.delay = Math.max(0, Math.min(120, Number(value) || 0));
      byId("tvDelay").value = settings.delay;
      byId("delayValue").textContent = settings.delay;
      save();
      processBuffer();
      render();
    }

    window.adjustDelay = amount => setDelay(Number(settings.delay) + Number(amount));
    byId("tvDelay").addEventListener("input", event => setDelay(event.target.value));
    byId("driverCount").value = settings.drivers;
    byId("driverCount").addEventListener("change", event => {
      settings.drivers = Number(event.target.value);
      save();
      render();
    });

    byId("radioTest").addEventListener("click",testRadioPlayback);
    byId("incidentToggle").checked = settings.incidentAlerts;
    byId("incidentToggle").addEventListener("change", event => {
      settings.incidentAlerts = event.target.checked;
      save(); render();
    });
    byId("autoReconnect").checked = settings.autoReconnect;
    byId("autoReconnect").addEventListener("change", event => {
      settings.autoReconnect = event.target.checked;
      save();
      clearTimeout(retryTimer);
      if (settings.autoReconnect && disconnected) connect();
    });

    function fullscreenLabel() {
      byId("fullscreen").textContent = document.body.classList.contains("fullscreen-mode")
        ? "Exit full screen" : "⛶ Full screen";
    }
    window.toggleFullscreen = async function () {
      const entering = document.body.classList.toggle("fullscreen-mode");
      fullscreenLabel();
      try {
        if (entering) {
          const root = document.documentElement;
          if (root.requestFullscreen) await root.requestFullscreen();
          else root.webkitRequestFullscreen?.();
        } else if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else if (document.webkitFullscreenElement) {
          document.webkitExitFullscreen?.();
        }
      } catch {}
      fullscreenLabel();
    };
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && document.body.classList.contains("fullscreen-mode") && !document.fullscreenElement && !document.webkitFullscreenElement) {
        document.body.classList.remove("fullscreen-mode");
        fullscreenLabel();
      }
    });
    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement) document.body.classList.remove("fullscreen-mode");
      fullscreenLabel();
    });

    setInterval(() => {
      processBuffer();
      updateClock();
      if (!demoMode && ready) renderCircuit(immediate.SessionInfo || {});
    }, 250);

    setDelay(settings.delay);
    connect();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
function raceDebug(type, payload) {
  const log = document.getElementById("f2DebugLog");
  if (!log || !document.getElementById("f2DebugToggle").checked || !type) return;
  log.value = new Date().toLocaleTimeString() + " " + type + "\n" + JSON.stringify(payload,null,2) + "\n\n" + log.value.slice(0,100000);
}
