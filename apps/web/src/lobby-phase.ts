/** The lobby defaults to daylight; an explicit user choice remains in force. */
export function lobbyPhase(): 'day' | 'night' {
  try { return localStorage.getItem('werewolf.lobby-phase') === 'night' ? 'night' : 'day'; }
  catch { return 'day'; }
}
