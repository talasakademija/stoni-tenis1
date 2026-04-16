import { useState, useEffect, useCallback } from "react";

// --- ELO LOGIC ---
function getKFactor(matchesPlayed) {
  if (matchesPlayed < 20) return 40;
  if (matchesPlayed < 50) return 32;
  if (matchesPlayed < 100) return 24;
  return 16;
}

function expectedScore(ratingA, ratingB) {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
}

function calcNewRatings(rA, rB, winnerId, pA, pB, matchesA, matchesB) {
  const eA = expectedScore(rA, rB);
  const kA = getKFactor(matchesA);
  const kB = getKFactor(matchesB);
  const scoreA = winnerId === pA ? 1 : 0;
  const newRA = Math.round(rA + kA * (scoreA - eA));
  const newRB = Math.round(rB + kB * ((1 - scoreA) - (1 - eA)));
  return { newRA, newRB };
}

// --- STORAGE HELPERS ---
async function loadState() {
  try {
    const r = await window.storage.get("tt_state");
    return r ? JSON.parse(r.value) : null;
  } catch { return null; }
}

async function saveState(state) {
  try {
    await window.storage.set("tt_state", JSON.stringify(state));
  } catch (e) { console.error("Save error", e); }
}

function initialState() {
  return { players: {}, matches: [] };
}

// --- HELPERS ---
function getRank(elo) {
  if (elo >= 1800) return { label: "Grand Master", color: "#FFD700", icon: "♛" };
  if (elo >= 1600) return { label: "Master", color: "#E8A0FF", icon: "◆" };
  if (elo >= 1450) return { label: "Diamond", color: "#60EFFF", icon: "◈" };
  if (elo >= 1300) return { label: "Platinum", color: "#7FFFD4", icon: "▲" };
  if (elo >= 1150) return { label: "Gold", color: "#FFC940", icon: "●" };
  return { label: "Bronze", color: "#CD7F32", icon: "○" };
}

function getStreak(matches, playerId) {
  const playerMatches = [...matches]
    .filter(m => m.winner === playerId || m.loser === playerId)
    .sort((a, b) => b.timestamp - a.timestamp);
  if (!playerMatches.length) return { type: null, count: 0 };
  const latest = playerMatches[0].winner === playerId ? "W" : "L";
  let count = 0;
  for (const m of playerMatches) {
    const result = m.winner === playerId ? "W" : "L";
    if (result === latest) count++;
    else break;
  }
  return { type: latest, count };
}

function getH2H(matches, pA, pB) {
  const relevant = matches.filter(
    m => (m.winner === pA && m.loser === pB) || (m.winner === pB && m.loser === pA)
  );
  const wins = relevant.filter(m => m.winner === pA).length;
  return { total: relevant.length, wins, losses: relevant.length - wins };
}

function getBestWorst(matches, playerId, players) {
  const opponents = {};
  for (const m of matches) {
    if (m.winner !== playerId && m.loser !== playerId) continue;
    const opp = m.winner === playerId ? m.loser : m.winner;
    if (!opponents[opp]) opponents[opp] = { wins: 0, losses: 0 };
    if (m.winner === playerId) opponents[opp].wins++;
    else opponents[opp].losses++;
  }
  let best = null, worst = null, bestRate = -1, worstRate = 2;
  for (const [id, rec] of Object.entries(opponents)) {
    const total = rec.wins + rec.losses;
    if (total < 3) continue;
    const rate = rec.wins / total;
    if (rate > bestRate) { bestRate = rate; best = { id, ...rec, rate }; }
    if (rate < worstRate) { worstRate = rate; worst = { id, ...rec, rate }; }
  }
  return { best, worst };
}

// --- COMPONENTS ---
function Avatar({ name, size = 40, elo }) {
  const colors = ["#FF6B6B","#FFD93D","#6BCB77","#4D96FF","#FF6BB5","#FF9A3C","#A855F7","#06B6D4"];
  const idx = name.charCodeAt(0) % colors.length;
  const rank = getRank(elo || 1000);
  return (
    <div style={{
      width: size, height: size, borderRadius: "50%",
      background: `linear-gradient(135deg, ${colors[idx]}, ${colors[(idx+3)%colors.length]})`,
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: size * 0.4, fontWeight: 800, color: "#fff",
      border: `2.5px solid ${rank.color}`, flexShrink: 0,
      boxShadow: `0 0 12px ${rank.color}44`
    }}>
      {name[0].toUpperCase()}
    </div>
  );
}

function TabBtn({ label, active, onClick }) {
  return (
    <button onClick={onClick} style={{
      padding: "8px 18px", border: "none", borderRadius: 20,
      background: active ? "#E8FF47" : "transparent",
      color: active ? "#0A0A0A" : "#888",
      fontFamily: "inherit", fontWeight: active ? 800 : 500,
      fontSize: 13, cursor: "pointer", transition: "all 0.2s",
      letterSpacing: active ? "0.02em" : "0"
    }}>{label}</button>
  );
}

// --- MAIN APP ---
export default function TableTennisApp() {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("leaderboard");
  const [loading, setLoading] = useState(true);

  // Add Match state
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [winner, setWinner] = useState("");
  const [newPlayer, setNewPlayer] = useState("");
  const [matchMsg, setMatchMsg] = useState(null);
  const [selectedPlayer, setSelectedPlayer] = useState(null);

  useEffect(() => {
    loadState().then(s => {
      setData(s || initialState());
      setLoading(false);
    });
  }, []);

  const persist = useCallback((newData) => {
    setData(newData);
    saveState(newData);
  }, []);

  if (loading || !data) return (
    <div style={{ background: "#0A0A0A", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ color: "#E8FF47", fontFamily: "monospace", fontSize: 18 }}>Učitavanje...</div>
    </div>
  );

  const playerList = Object.entries(data.players)
    .map(([id, p]) => ({ id, ...p }))
    .sort((a, b) => b.elo - a.elo);

  function addPlayer() {
    const name = newPlayer.trim();
    if (!name || data.players[name]) return;
    const updated = {
      ...data,
      players: { ...data.players, [name]: { elo: 1000, matches: 0, wins: 0, losses: 0, name } }
    };
    persist(updated);
    setNewPlayer("");
  }

  function submitMatch() {
    if (!p1 || !p2 || !winner || p1 === p2) return;
    const loser = winner === p1 ? p2 : p1;
    const pData = data.players;
    const wP = pData[winner], lP = pData[loser];
    const { newRA, newRB } = calcNewRatings(
      wP.elo, lP.elo, winner, winner, loser, wP.matches, lP.matches
    );
    const diff = newRA - wP.elo;
    const match = { winner, loser, timestamp: Date.now(), eloChange: diff };
    const updated = {
      ...data,
      players: {
        ...pData,
        [winner]: { ...wP, elo: newRA, matches: wP.matches + 1, wins: wP.wins + 1 },
        [loser]: { ...lP, elo: newRB, matches: lP.matches + 1, losses: lP.losses + 1 }
      },
      matches: [...data.matches, match]
    };
    persist(updated);
    setMatchMsg({ winner, loser, diff });
    setP1(""); setP2(""); setWinner("");
    setTimeout(() => setMatchMsg(null), 3500);
  }

  const styles = {
    app: {
      background: "#0A0A0A", minHeight: "100vh", fontFamily: "'DM Mono', 'Courier New', monospace",
      color: "#F0F0F0", maxWidth: 520, margin: "0 auto", padding: "0 0 80px"
    },
    header: {
      padding: "28px 20px 16px",
      borderBottom: "1px solid #1E1E1E"
    },
    title: {
      fontSize: 26, fontWeight: 900, letterSpacing: "-0.02em",
      color: "#E8FF47", margin: 0, lineHeight: 1
    },
    subtitle: { fontSize: 11, color: "#555", marginTop: 4, letterSpacing: "0.15em" },
    tabs: {
      display: "flex", gap: 4, padding: "12px 16px",
      background: "#111", borderBottom: "1px solid #1E1E1E", overflowX: "auto"
    },
    section: { padding: "16px 20px" },
    card: {
      background: "#111", border: "1px solid #1E1E1E", borderRadius: 12,
      padding: "14px 16px", marginBottom: 10
    },
    input: {
      width: "100%", background: "#0A0A0A", border: "1px solid #2A2A2A",
      borderRadius: 8, color: "#F0F0F0", fontFamily: "inherit",
      fontSize: 14, padding: "10px 12px", outline: "none", boxSizing: "border-box"
    },
    select: {
      width: "100%", background: "#0A0A0A", border: "1px solid #2A2A2A",
      borderRadius: 8, color: "#F0F0F0", fontFamily: "inherit",
      fontSize: 14, padding: "10px 12px", outline: "none", boxSizing: "border-box",
      appearance: "none"
    },
    btn: {
      background: "#E8FF47", color: "#0A0A0A", border: "none",
      borderRadius: 8, padding: "10px 20px", fontFamily: "inherit",
      fontWeight: 800, fontSize: 13, cursor: "pointer", letterSpacing: "0.05em"
    },
    label: { fontSize: 10, color: "#555", letterSpacing: "0.12em", marginBottom: 5, display: "block" }
  };

  // --- LEADERBOARD TAB ---
  const LeaderboardTab = () => (
    <div style={styles.section}>
      {playerList.length === 0 && (
        <div style={{ textAlign: "center", color: "#444", padding: "40px 0", fontSize: 13 }}>
          Nema igrača. Dodaj prvog igrača ispod.
        </div>
      )}
      {playerList.map((p, i) => {
        const rank = getRank(p.elo);
        const streak = getStreak(data.matches, p.id);
        const wr = p.matches > 0 ? Math.round((p.wins / p.matches) * 100) : 0;
        return (
          <div key={p.id} onClick={() => { setSelectedPlayer(p.id); setTab("stats"); }}
            style={{ ...styles.card, cursor: "pointer", transition: "border-color 0.2s",
              borderColor: i === 0 ? "#E8FF4744" : "#1E1E1E" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ fontSize: 18, color: "#333", fontWeight: 900, width: 22, textAlign: "center" }}>
                {i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i+1}`}
              </div>
              <Avatar name={p.name} elo={p.elo} />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, fontSize: 15, letterSpacing: "-0.01em" }}>{p.name}</div>
                <div style={{ fontSize: 11, color: rank.color, marginTop: 2 }}>
                  {rank.icon} {rank.label}
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 22, fontWeight: 900, color: "#E8FF47", letterSpacing: "-0.03em" }}>{p.elo}</div>
                <div style={{ fontSize: 10, color: "#555" }}>{p.wins}W {p.losses}L · {wr}%</div>
              </div>
            </div>
            {streak.count >= 2 && (
              <div style={{ marginTop: 8, fontSize: 10, color: streak.type === "W" ? "#6BCB77" : "#FF6B6B",
                letterSpacing: "0.08em" }}>
                {streak.type === "W" ? "🔥" : "❄️"} {streak.count} {streak.type === "W" ? "POBEDE" : "PORAZA"} ZAREDOM
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  // --- ADD MATCH TAB ---
  const AddMatchTab = () => (
    <div style={styles.section}>
      {matchMsg && (
        <div style={{ ...styles.card, borderColor: "#E8FF4766", background: "#E8FF4711",
          textAlign: "center", marginBottom: 16 }}>
          <div style={{ fontSize: 20 }}>🏆</div>
          <div style={{ fontWeight: 800, color: "#E8FF47" }}>{matchMsg.winner} pobedio!</div>
          <div style={{ fontSize: 12, color: "#888", marginTop: 4 }}>
            +{matchMsg.diff} ELO · {matchMsg.loser} izgubio {matchMsg.diff} bodova
          </div>
        </div>
      )}
      <div style={styles.card}>
        <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.1em", color: "#555", marginBottom: 14 }}>
          UNESI MEČ
        </div>
        <label style={styles.label}>IGRAČ 1</label>
        <select style={{ ...styles.select, marginBottom: 10 }} value={p1} onChange={e => { setP1(e.target.value); if (winner !== e.target.value && winner !== p2) setWinner(""); }}>
          <option value="">Izaberi igrača...</option>
          {playerList.map(p => <option key={p.id} value={p.id}>{p.name} ({p.elo})</option>)}
        </select>
        <label style={styles.label}>IGRAČ 2</label>
        <select style={{ ...styles.select, marginBottom: 10 }} value={p2} onChange={e => { setP2(e.target.value); if (winner !== e.target.value && winner !== p1) setWinner(""); }}>
          <option value="">Izaberi igrača...</option>
          {playerList.filter(p => p.id !== p1).map(p => <option key={p.id} value={p.id}>{p.name} ({p.elo})</option>)}
        </select>
        {p1 && p2 && (
          <>
            <label style={styles.label}>POBEDNIK</label>
            <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
              {[p1, p2].map(pid => (
                <button key={pid} onClick={() => setWinner(pid)} style={{
                  flex: 1, padding: "10px", border: `2px solid ${winner === pid ? "#E8FF47" : "#2A2A2A"}`,
                  borderRadius: 8, background: winner === pid ? "#E8FF4722" : "#0A0A0A",
                  color: winner === pid ? "#E8FF47" : "#888",
                  fontFamily: "inherit", fontWeight: 800, fontSize: 13, cursor: "pointer"
                }}>
                  {pid}
                </button>
              ))}
            </div>
          </>
        )}
        <button style={{ ...styles.btn, width: "100%", opacity: (!p1 || !p2 || !winner) ? 0.4 : 1 }}
          onClick={submitMatch} disabled={!p1 || !p2 || !winner}>
          POTVRDI MEČ
        </button>
      </div>

      <div style={styles.card}>
        <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.1em", color: "#555", marginBottom: 14 }}>
          DODAJ IGRAČA
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <input style={{ ...styles.input, flex: 1 }} placeholder="Ime igrača..."
            value={newPlayer} onChange={e => setNewPlayer(e.target.value)}
            onKeyDown={e => e.key === "Enter" && addPlayer()} />
          <button style={styles.btn} onClick={addPlayer}>+</button>
        </div>
        {data.players[newPlayer?.trim()] && (
          <div style={{ fontSize: 11, color: "#FF6B6B", marginTop: 6 }}>Igrač već postoji.</div>
        )}
      </div>
    </div>
  );

  // --- STATS TAB ---
  const StatsTab = () => {
    const [view, setView] = useState(selectedPlayer || (playerList[0]?.id ?? null));
    useEffect(() => { if (selectedPlayer) setView(selectedPlayer); }, []);

    if (playerList.length === 0) return (
      <div style={{ ...styles.section, textAlign: "center", color: "#444", paddingTop: 60, fontSize: 13 }}>
        Nema igrača.
      </div>
    );

    const p = data.players[view];
    if (!p) return null;

    const rank = getRank(p.elo);
    const wr = p.matches > 0 ? Math.round((p.wins / p.matches) * 100) : 0;
    const streak = getStreak(data.matches, view);
    const { best, worst } = getBestWorst(data.matches, view, data.players);

    const recentMatches = [...data.matches]
      .filter(m => m.winner === view || m.loser === view)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 10);

    const opponents = playerList.filter(pp => pp.id !== view);

    return (
      <div style={styles.section}>
        <select style={{ ...styles.select, marginBottom: 14 }} value={view} onChange={e => setView(e.target.value)}>
          {playerList.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>

        {/* Profile card */}
        <div style={{ ...styles.card, borderColor: rank.color + "44" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 14 }}>
            <Avatar name={p.name} elo={p.elo} size={52} />
            <div>
              <div style={{ fontSize: 20, fontWeight: 900 }}>{p.name}</div>
              <div style={{ color: rank.color, fontSize: 12 }}>{rank.icon} {rank.label}</div>
            </div>
            <div style={{ marginLeft: "auto", textAlign: "right" }}>
              <div style={{ fontSize: 30, fontWeight: 900, color: "#E8FF47", letterSpacing: "-0.03em" }}>{p.elo}</div>
              <div style={{ fontSize: 10, color: "#555" }}>ELO RATING</div>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
            {[["POBEDE", p.wins, "#6BCB77"], ["PORAZI", p.losses, "#FF6B6B"], ["WIN%", wr + "%", "#FFD93D"]].map(([label, val, color]) => (
              <div key={label} style={{ background: "#0A0A0A", borderRadius: 8, padding: "10px 8px", textAlign: "center" }}>
                <div style={{ fontSize: 18, fontWeight: 900, color }}>{val}</div>
                <div style={{ fontSize: 9, color: "#555", letterSpacing: "0.1em" }}>{label}</div>
              </div>
            ))}
          </div>
          {streak.count >= 2 && (
            <div style={{ marginTop: 10, fontSize: 11, color: streak.type === "W" ? "#6BCB77" : "#FF6B6B",
              letterSpacing: "0.06em", textAlign: "center" }}>
              {streak.type === "W" ? "🔥" : "❄️"} {streak.count} {streak.type === "W" ? "pobeda" : "poraza"} zaredom
            </div>
          )}
        </div>

        {/* Fun facts */}
        {(best || worst) && (
          <div style={styles.card}>
            <div style={{ fontSize: 10, color: "#555", letterSpacing: "0.12em", marginBottom: 10 }}>ZANIMLJIVO</div>
            {best && (
              <div style={{ fontSize: 12, marginBottom: 6, color: "#6BCB77" }}>
                🏆 Najlakši protivnik: <strong>{best.id}</strong> ({Math.round(best.rate*100)}% pobeda, {best.wins}W/{best.losses}L)
              </div>
            )}
            {worst && worst.id !== best?.id && (
              <div style={{ fontSize: 12, color: "#FF6B6B" }}>
                💀 Najteži protivnik: <strong>{worst.id}</strong> ({Math.round(worst.rate*100)}% pobeda, {worst.wins}W/{worst.losses}L)
              </div>
            )}
          </div>
        )}

        {/* H2H */}
        {opponents.length > 0 && (
          <div style={styles.card}>
            <div style={{ fontSize: 10, color: "#555", letterSpacing: "0.12em", marginBottom: 10 }}>HEAD TO HEAD</div>
            {opponents.map(opp => {
              const h2h = getH2H(data.matches, view, opp.id);
              if (h2h.total === 0) return null;
              const pct = Math.round((h2h.wins / h2h.total) * 100);
              return (
                <div key={opp.id} style={{ marginBottom: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                    <span style={{ fontWeight: 700 }}>vs {opp.id}</span>
                    <span style={{ color: pct >= 50 ? "#6BCB77" : "#FF6B6B" }}>{h2h.wins}W – {h2h.losses}L</span>
                  </div>
                  <div style={{ height: 6, background: "#1A1A1A", borderRadius: 3, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${pct}%`, background: pct >= 50 ? "#6BCB77" : "#FF6B6B",
                      borderRadius: 3, transition: "width 0.5s" }} />
                  </div>
                </div>
              );
            }).filter(Boolean)}
          </div>
        )}

        {/* Recent matches */}
        {recentMatches.length > 0 && (
          <div style={styles.card}>
            <div style={{ fontSize: 10, color: "#555", letterSpacing: "0.12em", marginBottom: 10 }}>POSLEDNJI MEČEVI</div>
            {recentMatches.map((m, i) => {
              const won = m.winner === view;
              const opp = won ? m.loser : m.winner;
              const date = new Date(m.timestamp).toLocaleDateString("sr-RS");
              return (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                  <div style={{ width: 28, height: 28, borderRadius: 6, background: won ? "#6BCB7722" : "#FF6B6B22",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    fontSize: 12, fontWeight: 900, color: won ? "#6BCB77" : "#FF6B6B" }}>
                    {won ? "W" : "L"}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>
                      {won ? "pobedio" : "izgubio"} vs <strong>{opp}</strong>
                    </div>
                    <div style={{ fontSize: 10, color: "#555" }}>{date}</div>
                  </div>
                  <div style={{ fontSize: 12, color: won ? "#6BCB77" : "#FF6B6B", fontWeight: 700 }}>
                    {won ? `+${m.eloChange}` : `-${m.eloChange}`}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // --- HISTORY TAB ---
  const HistoryTab = () => {
    const recent = [...data.matches].sort((a, b) => b.timestamp - a.timestamp).slice(0, 30);
    if (recent.length === 0) return (
      <div style={{ ...styles.section, textAlign: "center", color: "#444", paddingTop: 60, fontSize: 13 }}>
        Nema odigranih mečeva.
      </div>
    );
    return (
      <div style={styles.section}>
        {recent.map((m, i) => {
          const date = new Date(m.timestamp);
          return (
            <div key={i} style={{ ...styles.card, display: "flex", alignItems: "center", gap: 12 }}>
              <Avatar name={m.winner} elo={data.players[m.winner]?.elo} size={34} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>
                  <span style={{ color: "#E8FF47" }}>{m.winner}</span>
                  <span style={{ color: "#444" }}> def. </span>
                  <span>{m.loser}</span>
                </div>
                <div style={{ fontSize: 10, color: "#555", marginTop: 2 }}>
                  {date.toLocaleDateString("sr-RS")} · {date.toLocaleTimeString("sr-RS", { hour: "2-digit", minute: "2-digit" })}
                </div>
              </div>
              <div style={{ fontSize: 12, color: "#6BCB77", fontWeight: 700 }}>+{m.eloChange} ELO</div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&display=swap');
        * { box-sizing: border-box; }
        ::-webkit-scrollbar { width: 4px; }
        ::-webkit-scrollbar-track { background: #0A0A0A; }
        ::-webkit-scrollbar-thumb { background: #2A2A2A; border-radius: 2px; }
        select option { background: #111; }
      `}</style>
      <div style={styles.app}>
        <div style={styles.header}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <h1 style={styles.title}>STONI TENIS</h1>
              <div style={styles.subtitle}>ELO TRACKER · {playerList.length} IGRAČA · {data.matches.length} MEČEVA</div>
            </div>
            <div style={{ fontSize: 28 }}>🏓</div>
          </div>
        </div>
        <div style={styles.tabs}>
          <TabBtn label="Rang lista" active={tab === "leaderboard"} onClick={() => setTab("leaderboard")} />
          <TabBtn label="Unesi meč" active={tab === "add"} onClick={() => setTab("add")} />
          <TabBtn label="Statistike" active={tab === "stats"} onClick={() => setTab("stats")} />
          <TabBtn label="Istorija" active={tab === "history"} onClick={() => setTab("history")} />
        </div>
        {tab === "leaderboard" && <LeaderboardTab />}
        {tab === "add" && <AddMatchTab />}
        {tab === "stats" && <StatsTab />}
        {tab === "history" && <HistoryTab />}
      </div>
    </>
  );
}
