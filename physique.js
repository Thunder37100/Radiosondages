function calculerTv(tC, tdC, presHpa) {
  const tdValide = isNaN(tdC) ? tC - 15 : Math.min(tC, tdC);
  const e = 6.112 * Math.exp((17.67 * tdValide) / (tdValide + 243.5));
  const r = (0.62197 * e) / Math.max(1, presHpa - e);
  const tK = tC + 273.15;
  return tK * ((1 + r / 0.62197) / (1 + r)) - 273.15;
}

const tempVirtuelle = calculerTv;

function tempThermometreMouille(tC, tdC, presHpa) {
  if (isNaN(tdC) || tdC >= tC) return tC;
  const es = 6.112 * Math.exp((17.67 * tC) / (tC + 243.5));
  const e = 6.112 * Math.exp((17.67 * tdC) / (tdC + 243.5));
  const rh = Math.min(100, Math.max(1, (e / es) * 100));
  return tC * Math.atan(0.151977 * Math.pow(rh + 8.313659, 0.5)) +
         Math.atan(tC + rh) - Math.atan(rh - 1.676331) +
         0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) - 4.686035;
}

function souleverParticule(niveaux, idxDepart, tInit, tdInit) {
  const nDepart = niveaux.at(idxDepart);
  const altDepart = nDepart.alt;
  const presDepart = nDepart.pres;

  const ecartSat = Math.max(0, tInit - tdInit);
  const hLCL = 125 * ecartSat;
  const altLCL = altDepart + hLCL;

  const tvInit = calculerTv(tInit, tdInit, presDepart);
  let traceParticule = Array.of({ pres: presDepart, temp: tInit, t: tInit, tv: tvInit });

  let cape = 0;
  let cin = 0;
  let tParc = tInit;
  let estSature = (ecartSat <= 0.1);

  for (let i = idxDepart; i < niveaux.length - 1; i++) {
    const n1 = niveaux.at(i);
    const n2 = niveaux.at(i + 1);
    const dz = n2.alt - n1.alt;
    if (dz <= 0) continue;

    const pMoy = (n1.pres + n2.pres) / 2;
    const zMoy = (n1.alt + n2.alt) / 2;

    if (!estSature && zMoy >= altLCL) {
      estSature = true;
    }

    if (!estSature) {
      tParc -= 0.0098 * dz;
    } else {
      const tK = tParc + 273.15;
      const es = 6.112 * Math.exp((17.67 * tParc) / (tParc + 243.5));
      const rs = (0.62197 * es) / Math.max(1, pMoy - es);
      const lv = 2.501e6 - 2370 * tParc;
      const gammaS = (9.80665 * (1 + (lv * rs) / (287.05 * tK))) /
                     (1005.7 + (lv * lv * rs * 0.62197) / (287.05 * tK * tK));
      tParc -= (gammaS * dz) / 1000;
    }

    const tdParc = estSature ? tParc : Math.min(tParc, tdInit - 0.0018 * (n2.alt - altDepart));
    const tvParc = calculerTv(tParc, tdParc, n2.pres);
    traceParticule.push({ pres: n2.pres, temp: tParc, t: tParc, tv: tvParc });

    const tvEnv = calculerTv(n2.temp, n2.dwpt, n2.pres);
    const tvEnvK = tvEnv + 273.15;
    const tvParcK = tvParc + 273.15;
    const flottabilite = 9.80665 * ((tvParcK - tvEnvK) / tvEnvK) * dz;

    if (flottabilite > 0) {
      cape += flottabilite;
    } else if (n2.pres > 500 && cape === 0) {
      cin += flottabilite;
    }
  }

  return { cape: cape, cin: cin, hLCL: hLCL, trace: traceParticule };
}

function calculerIndices(niveaux) {
  if (!niveaux || niveaux.length < 3) return null;

  const sol = niveaux.at(0);
  const altSol = sol.alt;

  // 1. SB (Surface-Based)
  const tdSol = isNaN(sol.dwpt) ? sol.temp - 10 : Math.min(sol.temp, sol.dwpt);
  const resSB = souleverParticule(niveaux, 0, sol.temp, tdSol);
  document.getElementById("val-sbcape").innerText = `${Math.round(resSB.cape)} J/kg`;
  document.getElementById("val-sbcin").innerText = `${Math.round(resSB.cin)} J/kg`;
  document.getElementById("val-lcl").innerText = `${Math.round(resSB.hLCL)} m AGL`;

  // 2. ML (Mixed Layer 100 hPa)
  let sumTheta = 0, sumR = 0, poidsTotal = 0;
  for (let i = 0; i < niveaux.length - 1; i++) {
    const n1 = niveaux.at(i), n2 = niveaux.at(i + 1);
    if (sol.pres - n1.pres >= 100) break;
    const pBas = n1.pres;
    const pHaut = Math.max(n2.pres, sol.pres - 100);
    const dp = pBas - pHaut;
    if (dp > 0) {
      const pMoy = (pBas + pHaut) / 2;
      const tMoy = (n1.temp + n2.temp) / 2;
      const td1 = isNaN(n1.dwpt) ? n1.temp : n1.dwpt;
      const td2 = isNaN(n2.dwpt) ? n2.temp : n2.dwpt;
      const tdMoy = (td1 + td2) / 2;

      const theta = (tMoy + 273.15) * Math.pow(1000 / pMoy, 0.2854);
      const e = 6.112 * Math.exp((17.67 * tdMoy) / (tdMoy + 243.5));
      const r = (0.62197 * e) / Math.max(1, pMoy - e);

      sumTheta += theta * dp;
      sumR += r * dp;
      poidsTotal += dp;
    }
  }

  let resML = { cape: 0, cin: 0 };
  if (poidsTotal > 0) {
    const thetaMoy = sumTheta / poidsTotal;
    const rMoy = sumR / poidsTotal;
    const tML = thetaMoy * Math.pow(sol.pres / 1000, 0.2854) - 273.15;
    const eML = (rMoy * sol.pres) / (0.62197 + rMoy);
    const tdML = (243.5 * Math.log(eML / 6.112)) / (17.67 - Math.log(eML / 6.112));
    resML = souleverParticule(niveaux, 0, tML, Math.min(tML, tdML));
  }
  document.getElementById("val-mlcape").innerText = `${Math.round(resML.cape)} J/kg`;
  document.getElementById("val-mlcin").innerText = `${Math.round(resML.cin)} J/kg`;

  // 3. MU (Most Unstable)
  let meilleurMU = resSB;
  for (let i = 1; i < niveaux.length; i++) {
    const n = niveaux.at(i);
    if (sol.pres - n.pres > 300) break;
    if (isNaN(n.temp) || isNaN(n.dwpt)) continue;
    const res = souleverParticule(niveaux, i, n.temp, Math.min(n.temp, n.dwpt));
    if (res.cape > meilleurMU.cape) {
      meilleurMU = res;
    }
  }
  document.getElementById("val-mucape").innerText = `${Math.round(meilleurMU.cape)} J/kg`;
  document.getElementById("val-mucin").innerText = `${Math.round(meilleurMU.cin)} J/kg`;

  // 4. Gradient thermique 700-500 hPa
  let t700 = null, z700 = null, t500 = null, z500 = null;
  for (let i = 0; i < niveaux.length - 1; i++) {
    const n1 = niveaux.at(i), n2 = niveaux.at(i + 1);
    if (n1.pres >= 700 && n2.pres <= 700) {
      const f = (700 - n1.pres) / (n2.pres - n1.pres || 1);
      t700 = n1.temp + f * (n2.temp - n1.temp);
      z700 = n1.alt + f * (n2.alt - n1.alt);
    }
    if (n1.pres >= 500 && n2.pres <= 500) {
      const f = (500 - n1.pres) / (n2.pres - n1.pres || 1);
      t500 = n1.temp + f * (n2.temp - n1.temp);
      z500 = n1.alt + f * (n2.alt - n1.alt);
    }
  }
  if (t700 !== null && t500 !== null && z500 > z700) {
    const lapse = ((t700 - t500) / ((z500 - z700) / 1000));
    document.getElementById("val-lapse").innerText = `${lapse.toFixed(1)} °C/km`;
  }

  // 5. Cinématique (Cisaillement & SRH Bunkers)
  const niveauxVent = niveaux.filter(n => !isNaN(n.u) && !isNaN(n.v) && !isNaN(n.alt));

  function interpAltAGL(cibleAGL) {
    if (niveauxVent.length < 2) return null;
    const cibleAlt = altSol + cibleAGL;
    if (cibleAlt <= niveauxVent.at(0).alt) return { u: niveauxVent.at(0).u, v: niveauxVent.at(0).v };
    if (cibleAlt >= niveauxVent.at(-1).alt) return { u: niveauxVent.at(-1).u, v: niveauxVent.at(-1).v };
    for (let i = 0; i < niveauxVent.length - 1; i++) {
      const n1 = niveauxVent.at(i), n2 = niveauxVent.at(i + 1);
      if (n1.alt <= cibleAlt && n2.alt >= cibleAlt) {
        const f = (n2.alt === n1.alt) ? 0 : (cibleAlt - n1.alt) / (n2.alt - n1.alt);
        return { u: n1.u + f * (n2.u - n1.u), v: n1.v + f * (n2.v - n1.v) };
      }
    }
    return null;
  }

  const v0 = interpAltAGL(0), v1 = interpAltAGL(1000), v6 = interpAltAGL(6000);
  let sh1 = 0, sh6 = 0;

  if (v0 && v1) {
    sh1 = Math.hypot(v1.u - v0.u, v1.v - v0.v);
    document.getElementById("val-shear1").innerText = `${sh1.toFixed(1)} m/s (${(sh1 * 1.94384).toFixed(0)} kt)`;
  }
  if (v0 && v6) {
    sh6 = Math.hypot(v6.u - v0.u, v6.v - v0.v);
    document.getElementById("val-shear6").innerText = `${sh6.toFixed(1)} m/s (${(sh6 * 1.94384).toFixed(0)} kt)`;
  }

  let sumU = 0, sumV = 0, count = 0;
  let vecteurRM = null;
  let srh1 = 0, srh3 = 0;

  for (let z = 0; z <= 6000; z += 500) {
    const vz = interpAltAGL(z);
    if (vz) { sumU += vz.u; sumV += vz.v; count++; }
  }
  if (count > 0 && v0 && v6) {
    const meanU = sumU / count, meanV = sumV / count;
    const dU = v6.u - v0.u, dV = v6.v - v0.v;
    const mag = Math.hypot(dU, dV) || 1;
    const cx = meanU + 7.5 * (dV / mag), cy = meanV - 7.5 * (dU / mag);
    vecteurRM = { u: cx, v: cy };

    for (let i = 0; i < niveauxVent.length - 1; i++) {
      const n1 = niveauxVent.at(i), n2 = niveauxVent.at(i + 1);
      const agl2 = n2.alt - altSol;
      if (agl2 <= 3000) {
        const hel = (n2.u - cx) * (n1.v - cy) - (n1.u - cx) * (n2.v - cy);
        if (agl2 <= 1000) srh1 += hel;
        srh3 += hel;
      }
    }
    document.getElementById("val-srh1").innerText = `${Math.round(srh1)} m²/s²`;
    document.getElementById("val-srh3").innerText = `${Math.round(srh3)} m²/s²`;
  }

  // 6. Indices composites (SCP et STP)
  const termeShear = Math.min(1.5, Math.max(0, sh6 / 20));
  const scp = (meilleurMU.cape / 1000) * (srh3 / 50) * termeShear;
  const termeLCL = Math.min(1, Math.max(0, (2000 - resSB.hLCL) / 1000));
  const termeCIN = resML.cin > -50 ? 1 : Math.max(0, (200 + resML.cin) / 150);
  const stp = (resML.cape / 1500) * termeLCL * (srh1 / 150) * termeShear * termeCIN;

  document.getElementById("val-scp").innerText = Math.max(0, scp).toFixed(1);
  document.getElementById("val-stp").innerText = Math.max(0, stp).toFixed(1);

  // 7. Évaluateur Keraunos
  evaluerRisqueKeraunos({
    sbCape: resSB.cape,
    sbCin: resSB.cin,
    muCape: meilleurMU.cape,
    sh1: sh1,
    sh6: sh6,
    srh1: srh1,
    scp: Math.max(0, scp),
    stp: Math.max(0, stp)
  });

  return { sb: resSB, mu: resSB, rm: vecteurRM };
}

function evaluerRisqueKeraunos(p) {
  const bloc = document.getElementById("bloc-risque-orage");
  const badge = document.getElementById("badge-risque");
  const detail = document.getElementById("detail-risque");
  if (!bloc || !badge || !detail) return;

  let classe = "niveau-nul";
  let titre = "0/5 — NUL";
  let texte = "Masse d'air stable, aucun potentiel convectif significatif.";

  if (p.muCape >= 3000 && p.sh6 >= 25 && (p.scp >= 12 || p.stp >= 3)) {
    classe = "niveau-extreme";
    titre = "5/5 — EXTRÊME";
    texte = "Configuration supercellulaire majeure : risque de grêle géante (> 10 cm), rafales > 150 km/h et fortes tornades (EF4–EF5).";
  } else if (p.muCape >= 2000 && p.sh6 >= 20 && (p.scp >= 6 || p.stp >= 1.5)) {
    classe = "niveau-violent";
    titre = "4/5 — VIOLENT";
    texte = "Forte instabilité et cisaillement profond : potentiel d'orages supercellulaires avec grêle de 5 à 9 cm, rafales 120–150 km/h ou tornade EF2–EF3.";
  } else if ((p.muCape >= 1000 && p.sh6 >= 15) || p.scp >= 2 || p.stp >= 0.5) {
    classe = "niveau-fort";
    titre = "3/5 — FORT";
    texte = "Environnement organisé : risque de grêlons de 2 à 4 cm, rafales convectives de 90 à 120 km/h, fortes pluies (> 50 mm/h) ou tornade EF0–EF1.";
  } else if (p.muCape >= 400 || p.scp >= 0.5) {
    classe = "niveau-modere";
    titre = "2/5 — MODÉRÉ";
    texte = "Instabilité modérée : cellules orageuses possibles avec grésil/grêle de 1 à 2 cm, rafales de 60 à 90 km/h et fortes averses.";
  } else if (p.muCape >= 50) {
    classe = "niveau-faible";
    titre = "1/5 — FAIBLE";
    texte = "Instabilité marginale : ondées orageuses isolées possibles sans phénomène sévère (grêle < 1 cm, rafales < 60 km/h).";
  }

  if (p.muCape >= 400 && p.sbCin < -150) {
    texte += " ⚠️ Forte CIN (< -150 J/kg) : forçage marqué requis pour briser le couvercle.";
  }

  bloc.className = `carte-risque ${classe}`;
  badge.innerText = titre;
  detail.innerText = texte;
}
