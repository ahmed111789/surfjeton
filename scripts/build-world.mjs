import { readFileSync, writeFileSync } from 'node:fs';
import { feature } from 'topojson-client';
const W = 360000 * Math.cos((43.5 * Math.PI) / 180);
const NW = { lat: 43.70, lng: -1.84 };
const mx = (lng) => ((lng + 180) / 360) * W;
const my = (lat) => { const p = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180; return (W / (2 * Math.PI)) * (Math.PI - Math.log(Math.tan(Math.PI / 4 + p / 2))); };
const X0 = mx(NW.lng), Y0 = my(NW.lat);
for (const res of ['110m', '50m']) {
  const topo = JSON.parse(readFileSync(`node_modules/world-atlas/land-${res}.json`, 'utf8'));
  const land = feature(topo, topo.objects.land);
  let d = '';
  const ring = (r) => {
    // Déroule les longitudes (contour continu à travers l'antiméridien), puis recentre le contour
    // pour que l'essentiel des terres reste entre -180° et 180°.
    const pts = []; let last = null, shift = 0;
    for (const [lng0, lat] of r) {
      if (last !== null && lng0 + shift - last > 180) shift -= 360;
      else if (last !== null && lng0 + shift - last < -180) shift += 360;
      last = lng0 + shift; pts.push([last, lat]);
    }
    const lngs = pts.map((p) => p[0]).sort((a, b) => a - b);
    const med = lngs[lngs.length >> 1];
    const off = med > 180 ? -360 : med < -180 ? 360 : 0;
    let prev = null, out = '';
    for (const [lng, lat] of pts) {
      const x = Math.round(mx(lng + off) - X0), y = Math.round(my(lat) - Y0);
      if (prev && prev[0] === x && prev[1] === y) continue;
      out += (prev ? 'L' : 'M') + x + ' ' + y; prev = [x, y];
    }
    return out + 'Z';
  };
  for (const f of land.features) {
    const g = f.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const poly of polys) for (const r of poly) d += ring(r);
  }
  writeFileSync(`world-${res}.txt`, d);
  console.log(res, (d.length / 1024).toFixed(0), 'Ko');
}
