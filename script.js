// F1 / F2 Race Display
(() => {
  function start() {
    const byId = id => document.getElementById(id);
    const settings = { drivers: 5, delay: 30, autoReconnect: true };

    try {
      Object.assign(settings, JSON.parse(localStorage.getItem("f1Settings") || "{}"));
    } catch {}

    const picker = byId("timingSeries") || document.createElement("select");
    if (!picker.id) {
      picker.id = "timingSeries";
      picker.setAttribute("aria-label", "Timing series");
      picker.add(new Option("Formula 1", "F1"));
      picker.add(new Option("Formula 2", "F2"));
      byId("connection").before(picker);
    }

    let generation = 0;
    let socket = null;
    let f2 = null;
    let retryTimer;
    let pollTimer;
    let disconnected = false;
    let live = {};
    let immediate = {};
    const immediateChannels = new Set(["WeatherData", "SessionInfo", "ExtrapolatedClock"]);
    let buffer = [];
    let ready = false;
    let snapshotTime = null;
    let previousSession = "";
    const positions = new Map();
    const changes = new Map();

    const channels = [
      "DriverList", "TimingData", "TimingAppData", "LapCount",
      "SessionInfo", "SessionStatus", "TrackStatus", "WeatherData",
      "ExtrapolatedClock"
    ];

    const colours = {
      SOFT: "#ff4444", MEDIUM: "#ffda44", HARD: "#ffffff",
      INTERMEDIATE: "#39d353", WET: "#4488ff"
    };

    const flags = {
      "1": ["GREEN FLAG", "#123923", "#65f69a"],
      "2": ["YELLOW FLAG", "#594700", "#ffda44"],
      "4": ["SAFETY CAR", "#594700", "#ffda44"],
      "5": ["RED FLAG", "#661111", "#ff6666"],
      "6": ["VIRTUAL SAFETY CAR", "#594700", "#ffda44"],
      "7": ["VSC ENDING", "#594700", "#ffda44"]
    };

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
      if (channel === "__snapshot") {
        if (snapshotTime === null) snapshotTime = received;
        const delayed = {};
        for (const [key, value] of Object.entries(data || {})) {
          if (immediateChannels.has(key)) {
            immediate[key] ||= {};
            merge(immediate[key], value);
          } else delayed[key] = value;
        }
        buffer.push({ received, channel, data: delayed });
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
        const { channel, data } = buffer.shift();
        if (channel === "__snapshot") {
          live = data || {};
          ready = true;
        } else {
          live[channel] ||= {};
          merge(live[channel], data);
        }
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

    function updateClock() {
      if (immediate.SessionInfo?.Type === "Race") return;
      if (["Finished", "Finalised", "Ends"].includes(live.SessionStatus?.Status)) {
        byId("lap").textContent = "SESSION ENDED";
        return;
      }

      const clock = immediate.ExtrapolatedClock;
      const parts = clock?.Remaining?.split(":").map(Number);
      if (parts?.length !== 3 || !parts.every(Number.isFinite)) return;
      let remaining = parts[0] * 3600 + parts[1] * 60 + parts[2];
      const utc = Date.parse(clock.Utc);
      if (clock.Extrapolating && Number.isFinite(utc)) {
        remaining -= Math.max(0, (Date.now() - utc) / 1000);
      }
      const seconds = Math.max(0, Math.ceil(remaining));
      byId("lap").textContent =
        String(Math.floor(seconds / 60)).padStart(2, "0") + ":" +
        String(seconds % 60).padStart(2, "0");
    }

    function render() {
      const session = immediate.SessionInfo || {};
      const race = session.Type === "Race";
      const state = live.SessionStatus?.Status;
      const ended = ["Finished", "Finalised", "Ends"].includes(state);
      const title = picker.value + " TIMING";
      const sessionKey = [picker.value, session.Meeting?.Key, session.Key].join("/");
      if (previousSession !== sessionKey) {
        previousSession = sessionKey;
        positions.clear();
        changes.clear();
      }

      document.querySelector("header small").textContent = ended ? "SESSION ENDED" : picker.value === "F2" ? [state, immediate.ExtrapolatedClock?.Remaining].filter(Boolean).join(" · ").toUpperCase() || title : title;
      document.querySelector(".race h2").textContent =
        [session.Meeting?.Name, session.Name].filter(Boolean).join(" — ") || title;
      const laps = live.LapCount || {};
      byId("lap").textContent = race && laps.CurrentLap != null
        ? `LAP ${laps.CurrentLap}/${laps.TotalLaps || "—"}` : state || "—";
      updateClock();

      const flag = ended ? ["SESSION ENDED", "#242830", "#ffffff"]
        : flags[live.TrackStatus?.Status] || ["AWAITING TRACK STATUS", "#242830", "#aaaaaa"];
      byId("flag").textContent = flag[0];
      byId("flag").style.background = flag[1];
      byId("flag").style.color = flag[2];

      document.querySelector(".headings").replaceChildren(
        ...["POS", "±", "DRIVER", "TYRE", "BEST LAP", "GAP"].map(label => span(label))
      );
      const footer = document.querySelectorAll("footer span");
      footer[0].textContent = `TRACK ${immediate.WeatherData?.TrackTemp ?? "—"}°C`;
      footer[1].textContent = `AIR ${immediate.WeatherData?.AirTemp ?? "—"}°C`;
      footer[2].textContent = settings.delay ? `DELAY ${settings.delay}s` : "DELAY OFF";

      const list = byId("drivers");
      list.replaceChildren();
      const ranked = Object.entries(live.TimingData?.Lines || {})
        .filter(([, row]) => Number(row?.Position) > 0)
        .sort((a, b) => Number(a[1].Position) - Number(b[1].Position));

      if (!ready || !ranked.length) {
        const seconds = Math.max(0, Math.ceil(
          (snapshotTime + settings.delay * 1000 - Date.now()) / 1000
        ));
        byId("flag").textContent = !ready && snapshotTime !== null ? "AWAITING TIMING DATA — " + seconds + "s" : "AWAITING TIMING DATA";
        const slotCount = Number(settings.drivers) === 99 ? (ranked.length || 22) : Number(settings.drivers);
        for (let i = 1; i <= slotCount; i++) {
          const row = document.createElement("div");
          row.className = "driver";
          row.append(span(i, "position-cell"), span("—", "position-change"), span("—"), span("—", "tyre-cell"), span("—", "lap-time"), span("—", "gap-time"));
          list.append(row);
        }
        return;
      }

      const times = ranked.map(([, row]) => lapSeconds(row.BestLapTime?.Value))
        .filter(time => time > 0);
      const fastest = times.length ? Math.min(...times) : null;
      const now = Date.now();

      ranked.forEach(([key, timing], index) => {
        const pos = Number(timing.Position);
        const old = positions.get(key);
        if (old !== undefined && old !== pos) {
          changes.set(key, { up: pos < old, delta: old - pos, expires: now + 5000 });
        }
        positions.set(key, pos);
        if (index >= settings.drivers) return;

        const row = document.createElement("div");
        row.className = "driver";
        const position = span("", "position-cell");
        position.append(span(pos));
        const positionChange = span("—", "position-change");
        const move = changes.get(key);
        if (move && move.expires > now) {
          const arrow = span((move.up ? "▲ " : "▼ ") + Math.abs(move.delta),
            "position-arrow position-" + (move.up ? "up" : "down"));
          arrow.dataset.expires = move.expires;
          arrow.title = `${Math.abs(move.delta)} position${Math.abs(move.delta) === 1 ? "" : "s"} ${move.up ? "gained" : "lost"}`;
          positionChange.replaceChildren(arrow);
        }

        const driver = live.DriverList?.[key] || {};
        const name = span(driver.Tla || key);
        name.style.color = /^[0-9a-f]{6}$/i.test(driver.TeamColour || "")
          ? "#" + driver.TeamColour : "#ffffff";

        const stints = Object.entries(live.TimingAppData?.Lines?.[key]?.Stints || {});
        const stint = stints.sort((a, b) => Number(b[0]) - Number(a[0]))
          .find(([, s]) => s?.Compound)?.[1];
        const compound = stint?.Compound || "";
        const tyreCell = span("", "tyre-cell");
        const tyre = span(compound.charAt(0) || "—", "tyre");
        tyre.style.borderColor = colours[compound] || "#555555";
        tyreCell.append(tyre, span(stint?.TotalLaps ?? "—", "tyre-age"));

        const best = timing.BestLapTime?.Value;
        const secs = lapSeconds(best);
        const lap = span(best || "—", "lap-time");
        if (fastest !== null && secs === fastest) lap.classList.add("fastest-lap");

        let gap = "—";
        if (race) gap = pos === 1 ? "LEADER" : timing.GapToLeader || "—";
        else if (fastest !== null && secs > fastest) gap = "+" + (secs - fastest).toFixed(3);

        row.append(position, positionChange, name, tyreCell, lap, span(gap, "gap-time"));
        list.append(row);
      });
    }

    function failed(id, message) {
      if (id !== generation || disconnected) return;
      disconnected = true;
      clearTimeout(pollTimer);
      status(message + (settings.autoReconnect ? " — retrying in 15s" : ""), "orange");
      if (settings.autoReconnect) retryTimer = setTimeout(connect, 15000);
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
              buffer = [];
              queue("__snapshot", msg.result || {});
              status("Connected to F1 timing", "#65f69a");
              processBuffer();
            } else if (msg.type === 1) {
              const [channel, data] = msg.arguments || [];
              if (channels.includes(channel) && data) queue(channel, data);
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

    async function connectF2(id) {
      try {
        if (!window.jQuery?.hubConnection) throw new Error("F2 timing library unavailable");
        const conn = jQuery.hubConnection("https://ltss.fiaformula2.com/streaming",
          { useDefaultPath: false });
        f2 = conn;
        const hub = conn.createHubProxy("Streaming");
      hub.on("datafeed", (...args) => raceDebug("F2 push", args));
        conn.disconnected(() => failed(id, "F2 disconnected"));
        await conn.start({ withCredentials: false });

        async function refresh() {
          if (id !== generation || disconnected) return;
          try {
           const snapshot = await hub.invoke("GetData2", "F2", ["data", "statsfeed", "weatherfeed", "sessionfeed", "trackfeed", "commentaryfeed", "timefeed", "racedetailsfeed"]);
            if (id !== generation || disconnected) return;
            raceDebug("F2 snapshot", snapshot);
            const data = snapshot?.data;
            if (!data?.[2]) throw new Error("No timing rows received");

            const session = data[1]?.Session || "";
            const drivers = {};
            const lines = {};
            for (const row of Object.values(data[2])) {
              const driver = row?.driver;
              const name = driver?.TLA || driver?.BroadcastName || driver?.FullName;
              if (!name || !(Number(row.Number) > 0)) continue;
              const key = "F2-" + (driver.FullName || name);
              drivers[key] = { Tla: name };
              const stats = snapshot.statsfeed?.[1];
const driverStats = Object.values(stats?.lines || stats || {}).find(stat =>
  driver.RacingNumber != null &&
  String(stat?.driver?.RacingNumber) === String(driver.RacingNumber)
);

lines[key] = {
  Position: Number(row.Number),
  GapToLeader: row.gap?.Value,
  BestLapTime: { Value: driverStats?.PersonalBestLapTime?.Value || "" }
};
            }
            queue("__snapshot", {
              SessionInfo: { Key: session, Name: snapshot.racedetailsfeed?.[1]?.Session || session, Type: session,
                Meeting: { Key: snapshot.racedetailsfeed?.[1]?.Round || "F2", Name: snapshot.racedetailsfeed?.[1]?.Race || "Formula 2" } },
WeatherData: { TrackTemp: snapshot.weatherfeed?.[1]?.tracktemp, AirTemp: snapshot.weatherfeed?.[1]?.airtemp },
TrackStatus: { Status: String(snapshot.trackfeed?.[1]?.Value || "") },
SessionStatus: { Status: snapshot.sessionfeed?.[1]?.Value },
ExtrapolatedClock: { Remaining: snapshot.timefeed?.[2], Extrapolating: false },
              DriverList: drivers,
              TimingData: { Lines: lines }
            });
            status("Connected to F2 timing", "#65f69a");
            processBuffer();
            pollTimer = setTimeout(refresh, 10000);
          } catch (error) {
            failed(id, "F2: " + (error?.message || error));
          }
        }
        await refresh();
      } catch (error) {
        failed(id, "F2: " + (error?.message || error));
      }
    }

    function connect() {
      const id = ++generation;
      clearTimeout(retryTimer);
      clearTimeout(pollTimer);
      socket?.close();
      f2?.stop();
      socket = null;
      f2 = null;
      disconnected = false;
      buffer = [];
      live = {};
      immediate = {};
      ready = false;
      snapshotTime = null;
      positions.clear();
      changes.clear();
      render();
      status(`Connecting to ${picker.value}…`, "orange");
      if (picker.value === "F2") connectF2(id);
      else connectF1(id);
    }

    window.connectLive = connect;
    picker.addEventListener("change", connect);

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
    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement) document.body.classList.remove("fullscreen-mode");
      fullscreenLabel();
    });

    setInterval(() => {
      processBuffer();
      updateClock();
      document.querySelectorAll(".position-arrow").forEach(arrow => {
        if (Number(arrow.dataset.expires) <= Date.now()) arrow.parentElement.textContent = "—";
      });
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
