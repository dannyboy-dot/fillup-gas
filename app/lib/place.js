// Where the user is: state from a station address, then the forecast area for that state.
export function stateFromAddress(addr) {
  const m = /,\s*([A-Z]{2})\s+\d{5}(?:-\d{4})?\b/.exec(addr ?? '');
  return m ? m[1] : null;
}

export function areaFor(state, areasJson, forecastAreas) {
  const code = state ? areasJson?.states?.[state] : null;
  return code && forecastAreas?.[code] ? code : 'NUS';
}
