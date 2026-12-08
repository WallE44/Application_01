// Encodeur protobuf minimal pour fabriquer des flux GTFS-realtime de test (format réel, relevé le 08/12/2026 :
// tripId « OCESN858056F1187_F:TER:… », stopId « StopPoint:OCETrain TER-87481705 », heures absolues + retard).

function varint(n) {
  let v = BigInt.asUintN(64, BigInt(n));
  const out = [];
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v > 0n) b |= 0x80;
    out.push(b);
  } while (v > 0n);
  return out;
}
const key = (field, wire) => varint((field << 3) | wire);
const enc = new TextEncoder();
const fVarint = (field, n) => [...key(field, 0), ...varint(n)];
const fBytes = (field, bytes) => [...key(field, 2), ...varint(bytes.length), ...bytes];
const fString = (field, s) => fBytes(field, [...enc.encode(s)]);

const event = (ev) => [...(ev.delay != null ? fVarint(1, ev.delay) : []), ...(ev.time != null ? fVarint(2, ev.time) : []), ...fVarint(3, 0)];

/**
 * trips : [{ tripId, startDate, relationship, updates: [{ stopId, seq, arrival: {delay,time}, departure, relationship }] }]
 * extra : champs inconnus ajoutés pour vérifier qu'ils sont ignorés.
 */
export function encodeFeed(trips, { timestamp = 1796700000, extra = true } = {}) {
  const header = [...fString(1, '2.0'), ...fVarint(2, 0), ...fVarint(3, timestamp)];
  const out = [...fBytes(1, header)];
  trips.forEach((t, i) => {
    const td = [...fString(1, t.tripId), ...fString(2, '08:00:00'), ...(t.startDate ? fString(3, t.startDate) : []), ...(t.relationship != null ? fVarint(4, t.relationship) : []), ...fString(5, 'route')];
    const tu = [...fBytes(1, td)];
    for (const u of t.updates ?? []) {
      const stu = [
        ...(u.seq != null ? fVarint(1, u.seq) : []),
        ...(u.arrival ? fBytes(2, event(u.arrival)) : []),
        ...(u.departure ? fBytes(3, event(u.departure)) : []),
        ...(u.stopId ? fString(4, u.stopId) : []),
        ...(u.relationship != null ? fVarint(5, u.relationship) : []),
        ...(extra ? fString(6, 'champ inconnu') : []),
      ];
      tu.push(...fBytes(2, stu));
    }
    if (extra) tu.push(...fVarint(4, timestamp), ...[...key(9, 1), 1, 2, 3, 4, 5, 6, 7, 8], ...[...key(10, 5), 1, 2, 3, 4]);
    const entity = [...fString(1, `e${i}`), ...fBytes(3, tu)];
    out.push(...fBytes(2, entity));
  });
  return new Uint8Array(out);
}

/** Heure locale → secondes Unix. */
export const unix = (y, mo, d, h, mi) => Math.floor(new Date(y, mo - 1, d, h, mi).getTime() / 1000);
