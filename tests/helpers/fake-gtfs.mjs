// GTFS statique SNCF simulé (format relevé le 08/12/2026 sur le fichier réel) et petit écrivain de zip.
import { crc32, deflateRawSync } from 'node:zlib';

/** Zip minimal : { nom: texte } → Buffer (deflate, ou « stocké » si stored=true). */
export function makeZip(files, { stored = false } = {}) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8');
    const data = stored ? raw : deflateRawSync(raw);
    const nameBuf = Buffer.from(name, 'utf8');
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(stored ? 0 : 8, 8);
    head.writeUInt32LE(crc32(raw), 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(raw.length, 22);
    head.writeUInt16LE(nameBuf.length, 26);
    locals.push(head, nameBuf, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(stored ? 0 : 8, 10);
    c.writeUInt32LE(crc32(raw), 16);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(raw.length, 24);
    c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(offset, 42);
    centrals.push(c, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const SN = '87481705';
const NT = '87481002';
const tid = (n, kind = 'TER', end = '20261211') => `OCESN${n}F1187_F:${kind}:FR:Line::GUID-${n}::${SN}:${NT}:3:745:${end}`;

/** Petit GTFS : TER, TGV, autocar, train sans montée, train passant après minuit, service hors période. */
export function sampleGtfs() {
  const trips = [
    'route_id,service_id,trip_id,trip_headsign,direction_id,block_id,shape_id',
    `R1,S1,${tid('858054')},858054,0,,`,
    `R2,S1,${tid('8900', 'OUI')},8900,0,,`,
    `R3,S1,${tid('39001', 'TER')},39001,0,,`, // autocar
    `R1,S2,${tid('858099')},858099,0,,`, // mardi seulement
    `R1,S3,${tid('858199')},,0,,`, // sans headsign, après minuit, sens retour
    `R1,S1,${tid('858000')},858000,0,,`, // montée interdite à Saint-Nazaire
    `R1,S9,${tid('858777')},858777,0,,`, // service hors période
    `R1,S1,${tid('858055')},858055,0,,`, // Nantes seulement (pas Saint-Nazaire)
    `R1,S1,${tid('858054b')},858054,0,,`, // doublon (même numéro, même heure)
  ];
  const st = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence,stop_headsign,pickup_type,drop_off_type,shape_dist_traveled'];
  const add = (n, kind, rows) => rows.forEach(([a, d, s, seq, p = '0', o = '0']) => st.push(`${tid(n, kind)},${a},${d},${s},${seq},,${p},${o},`));
  add('858054', 'TER', [['07:04:00', '07:04:00', `StopPoint:OCETrain TER-${SN}`, 0, '0', '1'], ['07:20:00', '07:21:00', 'StopPoint:OCETrain TER-87481614', 1], ['07:44:00', '07:44:00', `StopPoint:OCETrain TER-${NT}`, 2, '1', '0']]);
  add('8900', 'OUI', [['05:58:00', '06:04:00', `StopPoint:OCETGV INOUI-${NT}`, 1], ['05:23:00', '05:23:00', `StopPoint:OCETGV INOUI-${SN}`, 0, '0', '1'], ['08:15:00', '08:15:00', 'StopPoint:OCETGV INOUI-87391003', 2, '1', '0']]);
  add('39001', 'TER', [['07:00:00', '07:00:00', `StopPoint:OCECar TER-${SN}`, 0], ['07:50:00', '07:50:00', `StopPoint:OCECar TER-${NT}`, 1]]);
  add('858099', 'TER', [['09:10:00', '09:10:00', `StopPoint:OCETrain TER-${SN}`, 0], ['', '09:48:00', `StopPoint:OCETrain TER-${NT}`, 1]]);
  add('858199', 'TER', [['23:50:00', '', `StopPoint:OCETrain TER-${NT}`, 0], ['24:25:00', '24:25:00', `StopPoint:OCETrain TER-${SN}`, 1], ['bad', 'bad', 'Quai:inconnu', 2]]);
  add('858000', 'TER', [['06:00:00', '06:00:00', `StopPoint:OCETrain TER-${SN}`, 0, '1', '1'], ['06:40:00', '06:40:00', `StopPoint:OCETrain TER-${NT}`, 1]]);
  add('858777', 'TER', [['06:00:00', '06:00:00', `StopPoint:OCETrain TER-${SN}`, 0], ['06:40:00', '06:40:00', `StopPoint:OCETrain TER-${NT}`, 1]]);
  add('858055', 'TER', [['06:00:00', '06:00:00', `StopPoint:OCETrain TER-${NT}`, 0], ['06:40:00', '06:40:00', 'StopPoint:OCETrain TER-87481614', 1]]);
  add('858054b', 'TER', [['07:04:00', '07:04:00', `StopPoint:OCETrain TER-${SN}`, 0], ['07:44:00', '07:44:00', `StopPoint:OCETrain TER-${NT}`, 1]]);
  st.push('trip-inconnu,07:00:00,07:00:00,StopPoint:OCETrain TER-87481705,0,,0,0,');
  const cal = ['service_id,date,exception_type', 'S1,20261207,1', 'S1,20261208,1', 'S2,20261208,1', 'S3,20261207,1', 'S9,20270101,1', 'S1,20261209,1', 'S1,20261209,2'];
  return {
    'agency.txt': 'agency_id,agency_name\nSNCF,"SNCF, Voyageurs"\n',
    'trips.txt': trips.join('\r\n') + '\r\n',
    'stop_times.txt': st.join('\n') + '\n',
    'calendar_dates.txt': '﻿' + cal.join('\n') + '\n',
    'feed_info.txt': 'feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version\nSNCF,https://www.sncf.com,fr,20261207,20270531,"2026-12-07 21:48"\n',
  };
}
export const tripId = tid;
