// Lecture du flux temps réel SNCF ouvert (GTFS-realtime, format protobuf), sans clé :
// https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates
// Seuls les trains modifiés (retard, suppression) figurent dans ce flux.
// Décodeur protobuf minimal : seuls les champs utiles de la spécification GTFS-realtime sont lus.

export const GTFS_RT_URL = 'https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates';

export class GtfsRtError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'GtfsRtError';
    this.cause = cause;
  }
}

/** Valeurs des énumérations GTFS-realtime utiles. */
export const TRIP_CANCELED = 3; // TripDescriptor.ScheduleRelationship.CANCELED
export const TRIP_DELETED = 7; // TripDescriptor.ScheduleRelationship.DELETED
export const STOP_SKIPPED = 1; // StopTimeUpdate.ScheduleRelationship.SKIPPED

class Reader {
  constructor(buf, start = 0, end = buf.length) {
    this.buf = buf;
    this.pos = start;
    this.end = end;
  }
  /** Varint en BigInt (exact sur 64 bits). */
  varint() {
    let result = 0n;
    let shift = 0n;
    for (;;) {
      if (this.pos >= this.end) throw new GtfsRtError('Flux temps réel tronqué');
      const b = this.buf[this.pos++];
      result |= BigInt(b & 0x7f) << shift;
      if ((b & 0x80) === 0) return result;
      shift += 7n;
      if (shift > 63n) throw new GtfsRtError('Flux temps réel invalide (entier trop long)');
    }
  }
  bytes() {
    const len = Number(this.varint());
    const start = this.pos;
    this.pos += len;
    if (this.pos > this.end) throw new GtfsRtError('Flux temps réel tronqué');
    return [start, this.pos];
  }
  skip(wire) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.bytes();
    else if (wire === 5) this.pos += 4;
    else throw new GtfsRtError(`Flux temps réel invalide (type ${wire})`);
    if (this.pos > this.end) throw new GtfsRtError('Flux temps réel tronqué');
  }
  /** Parcourt les champs d'un message : fn(numéro, type, lecteur). */
  fields(fn) {
    while (this.pos < this.end) {
      const key = Number(this.varint());
      const field = key >>> 3;
      const wire = key & 7;
      if (!fn(field, wire)) this.skip(wire);
    }
  }
}

const utf8 = new TextDecoder();
const str = (r) => {
  const [s, e] = r.bytes();
  return utf8.decode(r.buf.subarray(s, e));
};
const sub = (r) => {
  const [s, e] = r.bytes();
  return new Reader(r.buf, s, e);
};

function stopTimeEvent(r) {
  const ev = {};
  r.fields((f, w) => {
    if (f === 1 && w === 0) ev.delay = Number(BigInt.asIntN(32, r.varint()));
    else if (f === 2 && w === 0) ev.time = Number(BigInt.asIntN(64, r.varint()));
    else return false;
    return true;
  });
  return ev;
}

function stopTimeUpdate(r) {
  const u = { scheduleRelationship: 0 };
  r.fields((f, w) => {
    if (f === 1 && w === 0) u.stopSequence = Number(r.varint());
    else if (f === 2 && w === 2) u.arrival = stopTimeEvent(sub(r));
    else if (f === 3 && w === 2) u.departure = stopTimeEvent(sub(r));
    else if (f === 4 && w === 2) u.stopId = str(r);
    else if (f === 5 && w === 0) u.scheduleRelationship = Number(r.varint());
    else return false;
    return true;
  });
  return u;
}

function tripDescriptor(r) {
  const t = { scheduleRelationship: 0 };
  r.fields((f, w) => {
    if (f === 1 && w === 2) t.tripId = str(r);
    else if (f === 3 && w === 2) t.startDate = str(r);
    else if (f === 4 && w === 0) t.scheduleRelationship = Number(r.varint());
    else return false;
    return true;
  });
  return t;
}

function tripUpdate(r) {
  const tu = { trip: null, updates: [] };
  r.fields((f, w) => {
    if (f === 1 && w === 2) tu.trip = tripDescriptor(sub(r));
    else if (f === 2 && w === 2) tu.updates.push(stopTimeUpdate(sub(r)));
    else return false;
    return true;
  });
  return tu;
}

/**
 * Décode un FeedMessage. Retourne { timestamp (ms), updates: Map(tripId → [tripUpdate…]) }.
 * `keep(tripId)` permet de ne garder que les trains utiles (économie de mémoire).
 */
export function decodeFeed(buf, keep = () => true) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const out = { timestamp: null, updates: new Map() };
  const r = new Reader(bytes);
  r.fields((f, w) => {
    if (f === 1 && w === 2) {
      const h = sub(r);
      h.fields((hf, hw) => {
        if (hf === 3 && hw === 0) {
          out.timestamp = Number(h.varint()) * 1000;
          return true;
        }
        return false;
      });
      return true;
    }
    if (f === 2 && w === 2) {
      let tu = null;
      const e = sub(r);
      e.fields((ef, ew) => {
        if (ef === 3 && ew === 2) {
          tu = tripUpdate(sub(e));
          return true;
        }
        return false;
      });
      const id = tu?.trip?.tripId;
      if (id && keep(id)) {
        if (!out.updates.has(id)) out.updates.set(id, []);
        out.updates.get(id).push(tu);
      }
      return true;
    }
    return false;
  });
  return out;
}
