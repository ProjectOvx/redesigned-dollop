// Roblox grind watchdog for AutoX.js. Phones download this file from GitHub and run it
// with the loader (watchdog.js). Push a change here and every phone picks it up.
// Never put a key, webhook or ID in this file: anyone can read it.
// Pings you on Discord when: the phone has just restarted, Roblox crashed (closed or
// on its home screen), or Roblox shows an error box (same account, lost connection,
// server shut down, kicked, idle, banned, ...). Restarts the auto clicker by itself if it crashes.
// It only tells you: it never puts the account back in the game itself.

// ===================== SETTINGS =====================
// Don't change these here: they come from watchdog-config.txt in the phone's Download
// folder, the same file for every phone. Send a new one and it is used within a minute.
// The phone's name is asked for on the first run and kept in watchdog.name.
var ROBLOX_PKG = "com.roblox.client";

// Auto clicker. Leave CLICKER_PKG "" to skip clicker handling.
// "Auto Clicker - Automatic tap" by True Developers Studio.
var CLICKER_PKG = "com.truedevelopersstudio.automatictap.autoclicker";
// After a crash: tap Multi Targets "ENABLE", then pick this saved configuration.
var CLICKER_ENABLE_ID = "enable_multi_mode_button";
// Its accessibility service (a crash switches it off; the watchdog switches it back on).
var CLICKER_SERVICE = "com.truedevelopersstudio.automatictap.autoclicker/com.truedevelopersstudio.autoclicker.WorkerService";
var CLICKER_CONFIG = "AS I Grind";
var SCRIPT_PATH = String(engines.myEngine().getSource());
var SCRIPT_DIR = SCRIPT_PATH.replace(/\/[^\/]*$/, "");

// Discord: the channel's webhook URL ("" = no messages), and the
// name to show for the account on this phone.
// The tracker bot: it DMs everyone who tracks this account in the database ("" = not used).
var BOT_URL = "";
var BOT_KEY = "";
var DISCORD_WEBHOOK = "";
var ACCOUNT_NAME = "";
// Your Discord user ID: you get pinged when the account goes offline.
var DISCORD_USER_ID = "";

// If AutoX.js itself crashes, it relaunches this script within this many minutes.
var RELAUNCH_MIN = 10;

var CHECK_EVERY_SEC = 20;      // how often to read the screen
var CLICKER_CHECK_SEC = 3;     // how often to check the clicker is still there (while grinding)

var PAUSED_MIN = 5;            // clicker paused in the middle of grinding: press play after this long

// Roblox app menu (not in a game). Needs 3+ of these on screen at once.
var HOME_WORDS = ["home", "charts", "avatar", "chat", "friends", "more", "discover", "party"];

// true = write everything it reads on screen to the log (for fixing detection).
var DEBUG = true;

// ==================================================================

// ---- stop file: create watchdog.stop next to this script to stop it.
// It blocks relaunches for 15 minutes, then is ignored and removed.
var STOP_FILE = SCRIPT_DIR + "/watchdog.stop";
function stopRequested() {
  if (!files.exists(STOP_FILE)) return false;
  var age = Date.now() - new java.io.File(STOP_FILE).lastModified();
  if (age > 15 * 60000) { files.remove(STOP_FILE); return false; }
  return true;
}
// ---- Discord messages (embeds; sent in the background so a dead internet never blocks it)
var RED = 0xED4245, GREEN = 0x57F287, ORANGE = 0xFAA61A, BLUE = 0x5865F2, GREY = 0x99AAB5;
function ts(ms) { return "<t:" + Math.floor(ms / 1000) + ":R>"; }       // Discord "x ago"
function dur(ms) {
  var m = Math.round(ms / 60000);
  if (m < 1) return "under a minute";
  if (m < 60) return m + (m === 1 ? " minute" : " minutes");
  var h = Math.floor(m / 60); m = m % 60;
  return h + (h === 1 ? " hour" : " hours") + (m ? " " + m + " min" : "");
}
// fields: [[name, value], ...] shown side by side
function discord(color, text, fields, ping) {
  log("discord: " + text);
  if (!DISCORD_WEBHOOK && !BOT_URL) return null;
  fields = fields || [];
  var embed = {
    title: ACCOUNT_NAME, description: text, color: color,
    timestamp: new Date().toISOString(),
    fields: fields.map(function (f) {
      return { name: f[0], value: String(f[1]).substring(0, 1000), inline: f[2] !== false };
    })
  };
  var report = {
    type: color === GREY ? "stopped" : "event",
    id: Date.now() + "-" + Math.floor(Math.random() * 1e9),   // the bot ignores repeats
    color: color, text: text, at: Date.now(), urgent: !!ping,
    online: !offlineSince || color === GREEN,
    silent: color === BLUE,                                   // "Watchdog started": no DM
    fields: fields.map(function (f) { return [f[0], String(f[1]), f[2] !== false]; })
  };
  return threads.start(function () {
    // Retry quickly at first (right after boot the internet takes a few seconds),
    // then every 30 s, for about 10 minutes in all.
    var useBot = !!BOT_URL;
    for (var i = 0; i < 45; i++) {
      if (useBot) {
        var code = tellBot(report);
        if (code >= 200 && code < 300) { log("bot told"); return; }
        if (code === 401 || code === 422) {
          useBot = false;     // trying again won't help
          log(code === 401 ? "Bot: wrong BOT_KEY" : "Bot: \"" + ACCOUNT_NAME + "\" is not in the database");
          toast(code === 401 ? "Watchdog: BOT_KEY is wrong" : "Watchdog: " + ACCOUNT_NAME + " is not in the database");
        }
      }
      // No bot, or it can't be reached: use the channel webhook if there is one.
      if (DISCORD_WEBHOOK && (!useBot || i >= 10)) {
        try {
          var body = { embeds: [embed] };
          // everyone in DISCORD_USER_ID (one ID, or several with commas between them)
          var ids = String(DISCORD_USER_ID).match(/\d{15,21}/g) || [];
          if (ping && ids.length) {
            body.content = ids.map(function (id) { return "<@" + id + ">"; }).join(" ");
            body.allowed_mentions = { users: ids };
          }
          var r = http.postJson(DISCORD_WEBHOOK, body);
          if (r && r.statusCode < 300) { log("discord sent"); return; }
        } catch (e) {}
      }
      if (!useBot && !DISCORD_WEBHOOK) return;
      sleep(i < 30 ? 2000 : 30000);
    }
  });
}

// A quiet message in the Discord channel only (about updates; nobody is pinged or DMed).
function channelNote(text) {
  if (!DISCORD_WEBHOOK) return;
  threads.start(function () {
    for (var i = 0; i < 5; i++) {
      sleep(Math.random() * 20000);     // many phones may say this at the same time
      try {
        var r = http.postJson(DISCORD_WEBHOOK, { embeds: [{ title: ACCOUNT_NAME, color: GREY,
          description: String(text).substring(0, 1500), timestamp: new Date().toISOString() }] });
        if (r && r.statusCode < 300) return;
      } catch (e) {}
    }
  });
}

// Sends one report to the bot. Returns the HTTP status (0 = could not reach it).
function tellBot(report) {
  try {
    report.account = ACCOUNT_NAME;
    var r = http.postJson(BOT_URL.replace(/\/+$/, "") + "/report", report, { headers: { "X-Phone-Key": BOT_KEY } });
    try { r.body.close(); } catch (e) {}
    return r.statusCode;
  } catch (e) { return 0; }
}

// Tells the bot this phone is alive, once a minute. If these stop, the bot DMs the trackers.
var lastCheckIn = 0;
function checkIn() {
  if (!BOT_URL || Date.now() - lastCheckIn < 55000) return;
  lastCheckIn = Date.now();
  var online = !offlineSince && !!onlineSince;
  threads.start(function () {
    var code = tellBot({ type: "checkin", online: online });
    if (code < 200 || code >= 300) log("Check-in with the bot failed: " + (code || "no answer"));
  });
}

var onlineSince = 0;    // when it was last seen in the game
var offlineSince = 0;   // when the current problem started (0 = all fine)
var reported = [];      // titles already sent for it
// One ping per problem. kind: title line, reason: details, todo: what to do,
// more: extra Discord fields. "Roblox crashed" is only sent at the start of an outage;
// an error box is also sent during one (e.g. after a restart), once per kind.
function reportOffline(kind, reason, todo, more) {
  var crash = kind.indexOf("Roblox crashed") >= 0;
  if (offlineSince && (crash || reported.indexOf(kind) >= 0)) return;
  reported.push(kind);
  if (!offlineSince) offlineSince = Date.now();
  clickerWasRunning = false;   // you set the clicker up again yourself
  var f = [];
  if (reason) f.push(["Reason", reason, false]);
  if (onlineSince) f.push(["Online Since", ts(onlineSince)]);
  f.push(["Offline Since", ts(offlineSince)]);
  discord(RED, kind + "\nThis account is no longer inside a server. " +
    (todo || PUT_BACK), f.concat(more || []), true);
}
function reportOnline() {
  if (offlineSince) {
    discord(GREEN, "✅ This account is back online and in a server.",
      [["Offline For", dur(Date.now() - offlineSince)], ["Offline Since", ts(offlineSince)]]);
    offlineSince = 0;
    reported = [];
    onlineSince = Date.now();
  }
  if (!onlineSince) onlineSince = Date.now();
}

// Marks a clean run; if it is still there at start-up, the last run died (AutoX.js crashed).
var RUN_FLAG = SCRIPT_DIR + "/watchdog.running";
function cleanExit() { files.remove(RUN_FLAG); }

if (stopRequested()) {
  toast("Watchdog was stopped recently. Delete watchdog.stop to start it now.");
  exit();
}

// ---- settings file: the newest watchdog-config*.txt in Download (a re-sent one may be
// called "watchdog-config (1).txt"). A copy is kept in case it is deleted from there.
var CONFIG_COPY = SCRIPT_DIR + "/watchdog-config.txt";
function findConfig() {
  var best = null;
  try {
    var list = new java.io.File("/sdcard/Download").listFiles();
    for (var i = 0; list && i < list.length; i++)
      if (/^watchdog-config.*\.txt$/i.test(String(list[i].getName())) &&
          (!best || list[i].lastModified() > best.lastModified())) best = list[i];
  } catch (e) { log("Could not look in Download: " + e); }
  if (best) return best;
  return files.exists(CONFIG_COPY) ? new java.io.File(CONFIG_COPY) : null;
}
function parseConfig(text) {
  var out = {};
  String(text).replace(/^\uFEFF/, "").split(/\r?\n/).forEach(function (l) {
    l = l.trim();
    var i = l.indexOf("=");
    if (!l || l.charAt(0) === "#" || i < 0) return;
    out[l.substring(0, i).trim().toUpperCase()] = l.substring(i + 1).trim().replace(/^"(.*)"$/, "$1");
  });
  return out;
}
var configStamp = "";
// Reads the settings if the file is new or changed. Returns false if there is no file.
function loadConfig() {
  var f = findConfig();
  if (!f) return false;
  var stamp = f.getPath() + "|" + f.lastModified();
  if (stamp === configStamp) return true;
  var text = files.read(String(f.getPath())), c = parseConfig(text);
  if (c.BOT_URL !== undefined) BOT_URL = c.BOT_URL;
  if (c.BOT_KEY !== undefined) BOT_KEY = c.BOT_KEY;
  if (c.DISCORD_WEBHOOK !== undefined) DISCORD_WEBHOOK = c.DISCORD_WEBHOOK;
  if (c.DISCORD_USER_ID !== undefined) DISCORD_USER_ID = c.DISCORD_USER_ID;
  if (c.CLICKER_CONFIG) CLICKER_CONFIG = c.CLICKER_CONFIG;
  if (Number(c.CHECK_EVERY_SEC) >= 5) CHECK_EVERY_SEC = Number(c.CHECK_EVERY_SEC);
  if (String(f.getPath()) !== CONFIG_COPY) files.write(CONFIG_COPY, String(text));
  if (configStamp) toast("Watchdog: new settings loaded");
  log("Settings loaded from " + f.getPath());
  configStamp = stamp;
  return true;
}
if (!loadConfig()) {
  toast("Watchdog: watchdog-config.txt is missing. Send it to this phone, then start again.");
  log("No watchdog-config.txt in Download");
  exit();
}

// ---- this phone's name (shown in Discord): asked once, kept in watchdog.name
var NAME_FILE = SCRIPT_DIR + "/watchdog.name";
function loadName() {
  if (files.exists(NAME_FILE)) ACCOUNT_NAME = String(files.read(NAME_FILE)).trim();
  if (ACCOUNT_NAME) return;
  sleep(4000);               // if AutoX.js is only just opening, let it finish first
  var typed = "";
  var ask = threads.start(function () {
    try { typed = String(dialogs.rawInput("Roblox username on this phone", "") || "").trim(); }
    catch (e) { log("Could not ask for a name: " + e); }
  });
  ask.join(180000);          // nobody answered: carry on, and ask again next time
  ask.interrupt();
  if (typed) { ACCOUNT_NAME = typed; files.write(NAME_FILE, typed); }
  else ACCOUNT_NAME = "Unnamed phone";
}
loadName();

// ---- first thing: tell Discord if the phone has just been turned on
var bootedAt = Date.now() - android.os.SystemClock.elapsedRealtime();
var BOOT_FILE = SCRIPT_DIR + "/watchdog.boot";   // which boot was already reported
var bootId = String(bootedAt);
var bootReported = files.exists(BOOT_FILE) &&
  Math.abs(Number(String(files.read(BOOT_FILE)).trim()) - bootedAt) < 120000;
if (Date.now() - bootedAt < 15 * 60000 && bootReported) {
  offlineSince = bootedAt;           // already told you about this restart
} else if (Date.now() - bootedAt < 15 * 60000) {
  files.write(BOOT_FILE, bootId);
  offlineSince = bootedAt;
  discord(RED, "📱 The device has just restarted / turned on.\nThis account is not in a server. Put it back when you can.",
    [["Turned On", ts(bootedAt)]], true);
} else if (!files.exists(RUN_FLAG)) {
  discord(BLUE, "Watchdog started.");   // started by hand (silent after an AutoX.js crash)
}
files.write(RUN_FLAG, String(Date.now()));

// ---- restarting for an update: remember what was already reported, so nobody is told twice
var HANDOFF = SCRIPT_DIR + "/watchdog.handoff";
function beforeRestart() {
  files.write(HANDOFF, JSON.stringify({ at: Date.now(), offlineSince: offlineSince, onlineSince: onlineSince,
    reported: reported, clicker: clickerWasRunning }));
}
var handed = null;
if (files.exists(HANDOFF)) {
  try { handed = JSON.parse(String(files.read(HANDOFF))); } catch (e) {}
  files.remove(HANDOFF);
  if (handed && (Date.now() - handed.at > 180000 || handed.at < bootedAt)) handed = null;
  if (handed) { offlineSince = handed.offlineSince; onlineSince = handed.onlineSince; reported = handed.reported; }
}

// ---- relaunch after an AutoX.js crash: book a run of this script ahead of time
var TimedTasks = null;
try { TimedTasks = Packages.org.autojs.autojs.autojs.api.timing.TimedTasks.INSTANCE; } catch (e) {}
var lastBooked = 0;
function bookRelaunch() {
  if (!TimedTasks || Date.now() - lastBooked < RELAUNCH_MIN * 60000 / 2) return;
  try {
    TimedTasks.disposable(SCRIPT_PATH, java.lang.Long.valueOf(Date.now() + RELAUNCH_MIN * 60000));
    lastBooked = Date.now();
  } catch (e) { log("Could not book relaunch: " + e); }
}

// ---- start automatically: when the phone boots, and whenever AutoX.js itself starts
// (registers itself once; also covers phones that hold back the boot signal)
function ensureAutoStart() {
  try {
    var TM = Packages.org.autojs.autojs.timing.TimedTaskManager.INSTANCE;
    var triggers = [["android.intent.action.BOOT_COMPLETED", false],
                    ["org.autojs.autojs.action.startup", true]];
    triggers.forEach(function (t) {
      var existing = TM.getIntentTaskOfAction(t[0]).toList().blockingGet();
      for (var i = 0; i < existing.size(); i++)
        if (String(existing.get(i).getScriptPath()) === SCRIPT_PATH) return;
      var task = new Packages.org.autojs.autojs.timing.IntentTask();
      task.setAction(t[0]);
      task.setScriptPath(SCRIPT_PATH);
      task.setLocal(t[1]);
      TM.addTask(task);
      log("Registered auto start: " + t[0]);
    });
  } catch (e) { log("Could not register auto start: " + e); }
}
ensureAutoStart();

// ---- after a reboot Android may not reconnect AutoX.js's accessibility service.
// If AutoX.js has WRITE_SECURE_SETTINGS (granted once with adb), switch it back on here.
// Switches one accessibility service off and on so Android reconnects it.
function rebindAccessibility(service) {
  try {
    var Secure = android.provider.Settings.Secure;
    var cr = context.getContentResolver();
    var cur = String(Secure.getString(cr, "enabled_accessibility_services") || "");
    var rest = cur.split(":").filter(function (x) { return x && x !== service; }).join(":");
    Secure.putString(cr, "enabled_accessibility_services", rest);   // off ...
    sleep(1000);
    Secure.putString(cr, "enabled_accessibility_services", rest ? rest + ":" + service : service);  // ... and on
    Secure.putString(cr, "accessibility_enabled", "1");
    return true;
  } catch (e) { log("Could not switch accessibility for " + service + ": " + e); return false; }
}
function ensureAccessibility() {
  if (auto.service) return;
  if (rebindAccessibility(context.getPackageName() + "/com.stardust.autojs.core.accessibility.AccessibilityService"))
    log("Re-enabled accessibility");
}
ensureAccessibility();

auto.waitFor();
for (var w = 0; w < 30 && !auto.service; w++) sleep(1000);   // let it finish connecting
sleep(2000);
try { auto.setWindowFilter(function () { return true; }); } catch (e) {} // see overlays too
device.keepScreenOn(24 * 3600 * 1000);

// Tap Android's screen-capture prompt by itself, so a relaunch needs no help.
var acceptThread = threads.start(function () {
  for (var i = 0; i < 30; i++) {
    try {
      var b = textMatches("(?i)^(start now|start|allow|立即开始|允许)$").clickable(true).findOnce();
      if (b && b.packageName() !== ROBLOX_PKG) { b.click(); return; }
    } catch (e) {}   // accessibility may still be connecting
    sleep(500);
  }
});
if (!requestScreenCapture(true)) {   // true = landscape, Roblox runs landscape
  toast("Screen capture permission refused, stopping");
  exit();
}
acceptThread.interrupt();

var notForeground = 0;
var clickerMissing = 0;
// seen clicking in the game since the last outage
var clickerWasRunning = !!(handed && handed.clicker);
var lowMemoryTold = false;
var clickingSeen = 0;     // screen reads in a row with the clicker clicking
var pausedSince = 0;      // when it was paused in the middle of grinding (0 = not paused)

function say(msg) {
  log(new Date().toLocaleTimeString() + "  " + msg);
  toast(msg);
}

// Is a Roblox window showing? (currentPackage() alone can be out of date)
function robloxOnScreen() {
  if (currentPackage() === ROBLOX_PKG) return true;
  try { return packageName(ROBLOX_PKG).exists(); } catch (e) { return false; }
}

// Roblox games run landscape; the Roblox app's own home screen is portrait.
function screenIsPortrait() {
  try {
    var pt = new android.graphics.Point();
    context.getSystemService("window").getDefaultDisplay().getRealSize(pt);
    return pt.y > pt.x;
  } catch (e) { return false; }
}

// Screen captures can come back the other way round (e.g. a portrait image with the
// landscape screen shrunk into the middle). Converts a point in the image to the screen.
function toScreen(img, x, y) {
  try {
    var pt = new android.graphics.Point();
    context.getSystemService("window").getDefaultDisplay().getRealSize(pt);
    var cw = img.getWidth(), ch = img.getHeight();
    if (cw === pt.x && ch === pt.y) return { x: x, y: y };
    var k = Math.min(cw / pt.x, ch / pt.y);
    var ox = (cw - pt.x * k) / 2, oy = (ch - pt.y * k) / 2;
    return { x: Math.round((x - ox) / k), y: Math.round((y - oy) / k) };
  } catch (e) { return { x: x, y: y }; }
}

// Returns [{text, x, y}] for every piece of text on screen.
function readScreen() {
  var img = captureScreen();
  if (!img) return [];
  var out = [];
  try {
    var res = paddle.ocr(img);
    for (var i = 0; i < res.length; i++) {
      var r = res[i], b = r.bounds;
      var c = toScreen(img, b.centerX ? b.centerX() : (b.left + b.right) / 2,
                            b.centerY ? b.centerY() : (b.top + b.bottom) / 2);
      out.push({ text: String(r.text).toLowerCase().replace(/×/g, " "), x: c.x, y: c.y });
    }
  } catch (e) {
    log("OCR failed: " + e);
  }
  return out;
}

// ---- ROBLOX ERROR BOXES (start)
// Every Roblox error box ends with "(Error Code: N)", so the code decides the message;
// the box's wording is the backup for when the code can't be read.
// Each kind: title, reason, what to do.
var PUT_BACK = "Put it back when you can.";
var KINDS = {
  same:     { title: "👥 Same account launched on another device.", why: "The account joined from somewhere else", todo: "Not reconnecting." },
  internet: { title: "📶 Lost connection.", why: "The phone's internet or the link to the server dropped", todo: PUT_BACK },
  shutdown: { title: "🛑 The server shut down.", why: "The game server was closed (often a game update)", todo: PUT_BACK },
  maint:    { title: "🛠️ Roblox maintenance.", why: "Roblox shut the server down for maintenance", todo: "Try again in a few minutes." },
  idle:     { title: "💤 Kicked for being idle.", why: "No taps for 20 minutes: the auto clicker was probably not clicking", todo: "Put it back and check the clicker." },
  kick:     { title: "👢 Kicked by the game.", why: "The game or its moderators removed the account", todo: "Read the message, then put it back." },
  ban:      { title: "⛔ Banned from the game.", why: "The game has banned this account", todo: "Rejoining won't work." },
  flagged:  { title: "🚨 Kicked by Roblox's own protection.", why: "Roblox flagged the app or the phone", todo: "Check this one yourself before rejoining." },
  update:   { title: "⬆️ Roblox needs updating.", why: "The Roblox app on this phone is out of date", todo: "Update Roblox, then put it back." },
  access:   { title: "🔒 No access to the server.", why: "The account isn't allowed into this game or private server", todo: "Check the private server's access list or the account's settings." },
  full:     { title: "🈵 Server full.", why: "There was no space in the server", todo: "Try again in a bit." },
  memory:   { title: "🧠 Out of memory.", why: "The phone ran out of memory for Roblox", todo: "Restart the phone or close other apps, then put it back." },
  join:     { title: "🚪 Could not join the server.", why: "Joining the game failed", todo: "Try joining again." },
  roblox:   { title: "🌐 Roblox is having problems.", why: "Roblox's own services returned an error", todo: "Try again in a few minutes." },
  teleport: { title: "🌀 Teleport failed.", why: "Moving to another place in the game failed", todo: PUT_BACK },
  error:    { title: "🔌 Disconnected.", why: "Roblox showed an error", todo: PUT_BACK },
  lowmem:   { title: "🧠 Low memory warning.", why: "Still in the game, but Roblox may crash soon", todo: "", warning: true }
};
// Roblox's error codes (Enum.ConnectionError).
var CODE_KINDS = {
  same:     [264, 265, 273, 276],
  internet: [2, 3, 4, 8, 260, 261, 262, 266, 269, 277, 279, 290, 296, 297, 298],
  shutdown: [271, 274, 288, 301, 302],
  maint:    [275],
  idle:     [278],
  kick:     [267, 270, 291],
  ban:      [5, 600],
  flagged:  [257, 268, 281, 282, 299, 300, 304, 305, 306, 601],
  update:   [6, 7, 9, 259, 280],
  access:   [286, 294, 295, 307, 310, 311, 312, 313, 314, 515, 523, 524, 533, 541, 542, 543, 544, 773],
  full:     [518, 528, 772],
  join:     [512, 516, 517, 522, 526, 527, 610],
  roblox:   [525, 529, 611],
  teleport: [263, 768, 769, 770, 771, 774, 775],
  error:    [1, 10, 256, 258, 272, 284, 285, 287, 293, 303, 308, 309],
  lowmem:   [292]
};
var CODE_WHY = {   // a more exact reason than the kind's own
  264: "The account joined from another device", 265: "Roblox saw two connections from this account",
  268: "Roblox saw unexpected client behaviour", 279: "Could not connect to the server",
  281: "Roblox blocked this connection", 282: "Roblox blocked this phone's IP address",
  284: "The Roblox app itself failed", 285: "The app left the game",
  286: "The account no longer has access to this private server",
  287: "Roblox has taken this game down", 309: "Roblox has taken this game down",
  304: "Roblox's Android anti-cheat kicked it", 305: "Roblox kicked it for running on an emulator",
  306: "Roblox kicked it because the phone is rooted", 307: "The account's screen time limit was reached",
  517: "The server ended or became unavailable", 522: "The player you tried to join has left",
  533: "The account's privacy settings block this server", 541: "The private server's owner is not in the game",
  542: "The account needs an age check", 543: "The account needs a parent's approval",
  601: "This device is blocked from the game"
};
// Backup wording, first match wins (letters and digits only, so lost spaces don't matter).
var WORDING = [
  ["same",     ["same account", "different device", "loaded on another server", "data was loaded", "multiple connections detected"]],
  ["lowmem",   ["low memory warning", "device's memory is low", "using too much memory", "experience has become unstable"]],
  ["memory",   ["out of memory", "does not have enough memory"]],
  ["idle",     ["disconnected for being idle", "for being idle"]],
  ["maint",    ["shut down the server for maintenance"]],
  ["shutdown", ["temporarily shut down", "server was shutting down", "server has shut down", "shut down all game servers"]],
  ["ban",      ["you are banned", "you have been banned", "been banned from", "banned from this experience"]],
  ["flagged",  ["unexpected client behavior", "blocked connection"]],
  ["access",   ["no longer have access", "do not have permission to join", "privacy settings prevent", "place that is restricted", "destination place is restricted"]],
  ["update",   ["version of roblox may be out of date"]],
  ["kick",     ["kicked by this experience", "you have been kicked", "you were kicked"]],
  ["internet", ["check your internet connection", "connection timed out", "problem receiving data", "problem sending data", "problem streaming data", "failed to connect to the game", "lost connection to the game"]],
  ["full",     ["server is full", "requested experience is full", "party is too large"]],
  ["roblox",   ["experiencing technical difficulties", "server is currently busy", "a http error has occurred"]],
  ["join",     ["unable to find the server", "this experience has ended", "user you attempted to join", "error occured while joining", "experience is currently unavailable"]],
  ["teleport", ["teleport failed", "cannot find the destination place", "too many teleport requests", "invalid teleport"]],
  ["error",    ["lost connection due to an", "reconnect was unsuccessful"]]
];
var BOX_TITLES = ["disconnected", "lowmemorywarning", "outofmemory", "experienceunstable", "joinerror", "teleportfailed", "connectionfailed", "error"];
var BOX_BUTTONS = ["leave", "reconnect", "reconnectnow", "retry"];

function squash(s) { return String(s).toLowerCase().replace(/[^a-z0-9]/g, ""); }
function kindOfCode(code) {
  for (var k in CODE_KINDS) if (CODE_KINDS[k].indexOf(code) >= 0) return k;
  return "error";
}
function kindOfWording(sq) {
  for (var i = 0; i < WORDING.length; i++)
    for (var j = 0; j < WORDING[i][1].length; j++)
      if (sq.indexOf(squash(WORDING[i][1][j])) >= 0) return WORDING[i][0];
  return null;
}
// A kick (267) carries the game's own words: work out what it was really about.
function kindOfKick(sq) {
  var said = sq.split("moderationmessage")[1];
  if (said === undefined) said = sq;
  var k = kindOfWording(said);
  if (k && k !== "kick" && k !== "error") return k;
  if (/afk|idle|inactiv/.test(said)) return "idle";
  if (/shutdown|shuttingdown|restarting|serverupdate|gameupdate|updating|newversion/.test(said)) return "shutdown";
  if (/banned/.test(said)) return "ban";
  return "kick";
}
// words = [{text}] from the screen. Returns null (no error box) or
// {kind, code, sure, title, why, todo, warning, said}.
function findErrorBox(words) {
  var texts = words.map(function (w) { return String(w.text).trim(); });
  var all = texts.join(" "), sq = squash(all);
  var m = /err[o0]r\s*c[o0]de\s*[:：;.]?\s*(-?[0-9oil]{1,4})(?![a-z0-9])/i.exec(all);
  var code = m ? parseInt(m[1].toLowerCase().replace(/o/g, "0").replace(/[il]/g, "1"), 10) : null;
  if (code !== null && isNaN(code)) code = null;
  var kind = null;
  if (code === 267) kind = kindOfKick(sq);
  else if (code !== null) {
    kind = kindOfCode(code);
    if (kind === "error") kind = kindOfWording(sq) || "error";
  } else {
    // No code: the box's title or a button must be there on its own too, so that
    // players talking about it in the chat don't count.
    var pieces = texts.map(squash);
    var has = function (list) { return pieces.some(function (p) { return list.indexOf(p) >= 0; }); };
    var title = has(BOX_TITLES), button = has(BOX_BUTTONS);
    if (title || button) kind = kindOfWording(sq);
    if (kind === "kick") kind = kindOfKick(sq);
    if (!kind && title && button) kind = "error";   // a box with wording not listed here
  }
  if (!kind) return null;
  // What the box said: from its title to its code, without the game's text around it.
  var from = 0, to = texts.length;
  for (var i = 0; i < texts.length; i++) {
    if (BOX_TITLES.indexOf(squash(texts[i])) >= 0) from = i + 1;
    if (/err[o0]r\s*c[o0]de/i.test(texts[i])) { to = i + 1; break; }
  }
  if (from >= to) from = 0;
  var K = KINDS[kind];
  return { kind: kind, code: code, sure: code !== null, title: K.title,
    why: (code !== null && kind === kindOfCode(code) && CODE_WHY[code]) || K.why, todo: K.todo,
    warning: !!K.warning,
    said: texts.slice(from, to).filter(function (t) { return t.length > 2; }).join(" ").substring(0, 400) };
}
// ---- ROBLOX ERROR BOXES (end)

// Counts list entries that appear as a whole word somewhere on screen.
function countHits(words, list) {
  var n = 0;
  for (var j = 0; j < list.length; j++)
    for (var i = 0; i < words.length; i++) {
      var parts = words[i].text.split(/[^a-z0-9]+/);
      if (parts.indexOf(list[j]) >= 0) { n++; break; }
    }
  return n;
}

function tapNode(node) {
  var b = node.bounds();
  return node.click() || click(b.centerX(), b.centerY());
}

// Opens an app on the main screen (emulators can have extra hidden screens).
function openApp(pkg) {
  try {
    var it = context.getPackageManager().getLaunchIntentForPackage(pkg);
    it.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
    var opts = android.app.ActivityOptions.makeBasic();
    opts.setLaunchDisplayId(0);
    context.startActivity(it, opts.toBundle());
  } catch (e) { app.launchPackage(pkg); }
}

// Is the clicker's accessibility service connected (able to tap)?
function clickerServiceOn() {
  try {
    var am = context.getSystemService(android.content.Context.ACCESSIBILITY_SERVICE);
    var list = am.getEnabledAccessibilityServiceList(-1);
    for (var i = 0; i < list.size(); i++)
      if (String(list.get(i).getId()).indexOf(CLICKER_PKG + "/") === 0) return true;
  } catch (e) {}
  return false;
}

// Switches the clicker's accessibility service off: stops every tap it makes.
function clickerServiceOff() {
  try {
    var Secure = android.provider.Settings.Secure;
    var cr = context.getContentResolver();
    var cur = String(Secure.getString(cr, "enabled_accessibility_services") || "");
    Secure.putString(cr, "enabled_accessibility_services",
      cur.split(":").filter(function (x) { return x && x.indexOf(CLICKER_PKG + "/") !== 0; }).join(":"));
    return true;
  } catch (e) { log("Could not switch the clicker off: " + e); return false; }
}

// Clicker able to tap but its panel is not on screen = may be clicking hidden (e.g. after
// a reboot it can carry on with no panel). Only while Roblox is on screen: anywhere else
// it is just idle, or you are setting it up. Opening the clicker app switches it back on.
var hiddenClicks = 0;
var clickerSwitchedOff = false;
function stopHiddenClicker() {
  if (!CLICKER_PKG) return;
  if (clickerSwitchedOff && currentPackage() === CLICKER_PKG) {
    clickerSwitchedOff = false;
    if (!clickerServiceOn() && rebindAccessibility(CLICKER_SERVICE)) say("Clicker switched back on");
  }
  if (currentPackage() === CLICKER_PKG || !robloxOnScreen() || clickerRunning() || !clickerServiceOn()) {
    hiddenClicks = 0;
    return;
  }
  if (++hiddenClicks < 2) return;
  hiddenClicks = 0;
  if (clickerServiceOff()) {
    clickerSwitchedOff = true;
    say("Clicker on with no panel: switched it off");
    discord(ORANGE, "🖱️ The auto clicker was on with no panel showing, so it could click unseen. Switched it off.",
      [["To start it again", "Just open the clicker app: it switches back on by itself", false]]);
  }
}

function clickerRunning() {
  if (!CLICKER_PKG) return true;
  return packageName(CLICKER_PKG).findOnce() != null;
}

function startClicker() {
  if (!CLICKER_PKG) return;
  say("Restarting auto clicker");
  rebindAccessibility(CLICKER_SERVICE);
  sleep(1500);
  openApp(CLICKER_PKG);
  sleep(4000);
  var loaded = false;
  for (var t = 0; t < 15 && !loaded; t++) {
    var cfg = textContains(CLICKER_CONFIG).findOnce();     // config list is open
    if (cfg) {
      tapNode(cfg);
      log("Loaded clicker config: " + CLICKER_CONFIG);
      loaded = true;
      break;
    }
    var btn = id(CLICKER_ENABLE_ID).findOnce();
    if (!btn) {                     // Multi Targets ENABLE is below the screen: scroll to it
      var list = packageName(CLICKER_PKG).className("android.widget.ScrollView").findOnce();
      if (list) list.scrollForward();
      sleep(800);
      btn = id(CLICKER_ENABLE_ID).findOnce();
    }
    if (btn && /enable/i.test(btn.text())) {
      btn.click();                                          // works even off screen
    } else if (btn && /disable/i.test(btn.text())) {
      log("Multi mode already on");
      loaded = true;
      break;
    }
    sleep(1000);
  }
  if (loaded) discord(ORANGE, "🖱️ The auto clicker crashed. Restarted it.", [["Config", CLICKER_CONFIG]]);
  else discord(RED, "🖱️ The auto clicker crashed and could NOT be restarted.", [["Config", CLICKER_CONFIG]], true);
  sleep(1500);
  openApp(ROBLOX_PKG);   // back to the game
  sleep(3000);
  pressClickerPlay();
}

// The clicker panel's top button is blue (#2979FF): a triangle (play) when stopped,
// a square (stop) when clicking. Square = top-right corner blue; triangle = not.
// Returns {clicking: true}, or {clicking: false, x, y} with the middle of the play button,
// or null if the button can't be seen.
var CLICKER_BLUE = "#2979FF";
function clickerButton() {
  try {
    var img = captureScreen();
    if (!img) return null;
    var p = images.findColor(img, CLICKER_BLUE, { threshold: 10 });
    if (!p) return null;
    var x = Math.max(0, p.x - 120), y = Math.max(0, p.y - 120);   // whole button around p
    var w = Math.min(240, img.getWidth() - x), h = Math.min(240, img.getHeight() - y);
    var pts = images.findAllPointsForColor(img, CLICKER_BLUE, { threshold: 10, region: [x, y, w, h] });
    if (!pts || pts.length < 150) return null;          // too small to be the button
    var x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
    pts.forEach(function (q) {
      if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x;
      if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
    });
    var m = Math.max(2, Math.round((x1 - x0) / 15));    // a little in from the corner
    if (images.detectsColor(img, CLICKER_BLUE, x1 - m, y0 + m, 16)) return { clicking: true };   // square
    var at = toScreen(img, (x0 + x1) / 2, (y0 + y1) / 2);
    return { clicking: false, x: at.x, y: at.y };
  } catch (e) { log("play check failed: " + e); return null; }
}

// Taps the blue play button only if it is showing (clicker stopped).
function pressClickerPlay() {
  if (!CLICKER_PKG) return;
  for (var t = 0; t < 8; t++) {      // the panel can take a few seconds to appear
    var p = clickerButton();
    if (p && !p.clicking) {
      click(p.x, p.y);
      log("Pressed clicker play at " + p.x + "," + p.y);
      return;
    }
    sleep(1500);
  }
  log("Clicker play button not showing (already clicking?)");
}

// Just booted? Then Roblox is not in the game yet: one "device restarted" ping covers it.
say("Watchdog started");
bookRelaunch();
var inGame = false;   // last screen read said: in the game, nothing wrong

// Waits until the next screen read, checking the clicker every few seconds meanwhile.
function waitAndWatchClicker() {
  var end = Date.now() + CHECK_EVERY_SEC * 1000;
  while (Date.now() < end) {
    sleep(CLICKER_CHECK_SEC * 1000);
    if (inGame) checkClicker();
    stopHiddenClicker();
  }
}

// Auto clicker crashed: only if it was clicking in the game (grinding in the cave).
function checkClicker() {
  if (clickerRunning()) {
    clickerMissing = 0;
  } else if (clickerWasRunning) {
    clickerMissing++;
    if (clickerMissing >= 2) { startClicker(); clickerMissing = 0; }
  }
}

var rounds = 0;
while (true) {
  waitAndWatchClicker();
  if (++rounds === 4 && typeof codeWorks === "function") codeWorks();   // tells the loader this version is fine
  inGame = false;
  if (stopRequested()) { say("Stop file found, stopping"); var t = discord(GREY, "Watchdog stopped (stop file)."); if (t) t.join(15000); cleanExit(); exit(); }
  bookRelaunch();
  loadConfig();   // picks up a newly sent watchdog-config.txt
  checkIn();

  // 1. Roblox closed / crashed (something else in front)
  if (!robloxOnScreen()) {
    if (currentPackage() !== CLICKER_PKG) notForeground++;
    if (notForeground >= 2) reportOffline("💥 Roblox crashed or was closed.", "Roblox is not open");
    continue;
  }
  notForeground = 0;

  // 2. Roblox on its own home screen (portrait) = it crashed out of the game
  if (screenIsPortrait()) {
    reportOffline("💥 Roblox crashed.", "Roblox is on its home screen, not in the game");
    continue;
  }

  var words = readScreen();
  if (DEBUG) log("seen: " + words.map(function (w) { return w.text; }).join(" | "));

  // 3. A Roblox error box. Code not readable: look twice more before going by the wording.
  var box = findErrorBox(words);
  for (var tries = 0; box && !box.sure && tries < 2; tries++) {
    sleep(1500);
    words = readScreen();
    var again = findErrorBox(words);
    if (!again) { box = null; break; }   // it was only on screen for a moment
    box = again;
  }
  if (box) log("error box: " + box.kind + " code " + box.code);
  if (box && !box.warning) {
    var more = [];
    if (box.said) more.push(["Roblox Said", box.said, false]);
    if (box.code !== null) more.push(["Error Code", box.code]);
    reportOffline(box.title, box.why, box.todo, more);
    continue;
  }
  // 4. Low memory warning: still in the game, so one ping and carry on
  if (!box) lowMemoryTold = false;
  else if (!lowMemoryTold) {
    lowMemoryTold = true;
    discord(ORANGE, box.title + "\nThis account is still in the game, but Roblox may crash soon.",
      [["Roblox Said", box.said, false]], true);
  }

  // 5. Roblox menu text seen (backup for the portrait check)
  if (countHits(words, HOME_WORDS) >= 3) {
    reportOffline("💥 Roblox crashed.", "Roblox is on its home screen, not in the game");
    continue;
  }

  // In the game and nothing wrong: report "back online" if it was down
  reportOnline();

  // 6. Auto clicker crashed (also checked every few seconds until the next screen read)
  inGame = true;
  checkClicker();
  // After an outage the clicker is left alone while you walk into place. You pressing play
  // is the sign that you are ready: seen clicking twice in a row = watch it from now on.
  // Paused after that: you may be moving the character, so play is only pressed after a while.
  var button = clickerRunning() ? clickerButton() : null;
  if (button && button.clicking) {
    pausedSince = 0;
    if (!clickerWasRunning && ++clickingSeen >= 2) { clickerWasRunning = true; log("Clicker is clicking: watching it"); }
  } else {
    clickingSeen = 0;
    if (!clickerWasRunning || !button) pausedSince = 0;
    else if (!pausedSince) pausedSince = Date.now();
    else if (Date.now() - pausedSince >= PAUSED_MIN * 60000) {
      log("Clicker was paused for " + PAUSED_MIN + " minutes");
      pressClickerPlay();
      pausedSince = 0;
    }
  }
}

// END OF WATCHDOG CODE
