// --- 1. FORMULES THERMODYNAMIQUES ---
function pressionVapeurSat(tempC) {
  return 6.112 * Math.exp((17.67 * tempC) / (tempC + 243.5));
}

function rapportMelange(tdC, presHpa) {
  if (isNaN(tdC)) return 0;
  const e = pressionVapeurSat(tdC);
  return 0.622 * (e / Math.max(1, presHpa - e));
}

function tempVirtuelle(tempC, tdC, presHpa) {
  const w = rapportMelange(tdC, presHpa);
  return ((tempC + 273.15) * (1 + 0.61 * w)) - 273.15;
}

function tempThermometreMouille(tempC, tdC, presHpa) {
  if (isNaN(tdC)) return tempC;
  const eActuel = pressionVapeurSat(tdC);
  let bas = tdC;
  let haut = tempC;
  const gammaPsy = 0.000662 * presHpa; // Constante psychrométrique (hPa/°C)

  // Recherche par dichotomie (15 itérations = précision < 0.001 °C)
  for (let i = 0; i < 15; i++) {
    const milieu = (bas + haut) / 2;
    const fMilieu = pressionVapeurSat(milieu) - gammaPsy * (tempC - milieu) - eActuel;
    if (fMilieu > 0) {
      haut = milieu;
    } else {
      bas = milieu;
    }
  }
  return (bas + haut) / 2;
}

function gradientAdiabatiqueSature(tempC, presHpa) {
  const Tk = tempC + 273.15;
  const rs = rapportMelange(tempC, presHpa);
  const Lv = 2.501e6, Rd = 287.05, Rv = 461.5, cpd = 1005.0;
  const num = 1 + (Lv * rs) / (Rd * Tk);
  const den = 1 + (Lv * Lv * rs) / (cpd * Rv * Tk * Tk);
  return (9.81 / cpd) * (num / den);
}

// --- 2. ASCENDANCE D'UNE PARTICULE (CAPE / CIN VIRTUELLE) ---
function souleverParticule(niveaux, idxDepart, tInit, tdInit) {
  const nDepart = niveaux.at(idxDepart);
  const hLCL = Math.max(0, 125 * (tInit - tdInit));
  const altLCL = nDepart.alt + hLCL;
  const wInit = rapportMelange(tdInit, nDepart.pres);

    let cape = 0, cin = 0, cinTemp = 0, tParc = tInit;
  const tvInit = tempVirtuelle(tInit, tdInit, nDepart.pres);
  let traceParticule = Array.of({ pres: nDepart.pres, tv: tvInit });

  for (let i = idxDepart; i < niveaux.length - 1; i++) {
    const n1 = niveaux.at(i);
    const n2 = niveaux.at(i + 1);
    if (n2.pres < 100) break;

    const dz = n2.alt - n1.alt;
    const zMoy = (n1.alt + n2.alt) / 2;
    const pMoy = (n1.pres + n2.pres) / 2;

    const estSature = (zMoy >= altLCL);
    const gamma = estSature ? gradientAdiabatiqueSature(tParc, pMoy) : 0.00981;
    tParc -= gamma * dz;

    const wParc = estSature ? rapportMelange(tParc, pMoy) : wInit;
    const tvParc = ((tParc + 273.15) * (1 + 0.61 * wParc)) - 273.15;
    traceParticule.push({ pres: n2.pres, tv: tvParc });

    const tvEnvMoy = (n1.tv + n2.tv) / 2;
    const flott = 9.81 * ((tvParc - tvEnvMoy) / (tvEnvMoy + 273.15)) * dz;

    if (flott > 0) {
      cape += flott;
      cin += cinTemp;
      cinTemp = 0;
    } else if (n2.pres > 400) {
      cinTemp += flott;
    }
  }

  if (cape < 5) { cape = 0; cin = 0; }
  return { cape, cin, hLCL, trace: traceParticule };
}

// --- 3. CALCUL DE TOUS LES INDICES DU TABLEAU ---
function calculerIndices(niveaux) {
  const sol = niveaux.at(0);
  const altSol = sol.alt;

  // SB (Surface)
  const tdSol = isNaN(sol.dwpt) ? sol.temp : sol.dwpt;
  const resSB = souleverParticule(niveaux, 0, sol.temp, tdSol);
  document.getElementById("val-sbcape").innerText = `${Math.round(resSB.cape)} J/kg`;
  document.getElementById("val-sbcin").innerText = `${Math.round(resSB.cin)} J/kg`;
  document.getElementById("val-lcl").innerText = `${Math.round(resSB.hLCL)} m AGL`;

  // ML (Mixed Layer 100hPa — évaluée au milieu de la tranche : pSol - 50 hPa)
  let sumTheta = 0, sumR = 0, poidsTotal = 0;
  let idxMilieu = 0;
  const pMilieuCible = sol.pres - 50;

  for (let i = 0; i < niveaux.length - 1; i++) {
    const n1 = niveaux.at(i), n2 = niveaux.at(i + 1);
    if (Math.abs(n1.pres - pMilieuCible) < Math.abs(niveaux.at(idxMilieu).pres - pMilieuCible)) {
      idxMilieu = i;
    }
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
    const pDepartML = niveaux.at(idxMilieu).pres;
    const thetaMoy = sumTheta / poidsTotal;
    const rMoy = sumR / poidsTotal;
    const tML = thetaMoy * Math.pow(pDepartML / 1000, 0.2854) - 273.15;
    const eML = (rMoy * pDepartML) / (0.62197 + rMoy);
    const tdML = (243.5 * Math.log(eML / 6.112)) / (17.67 - Math.log(eML / 6.112));
    resML = souleverParticule(niveaux, idxMilieu, tML, Math.min(tML, tdML));
  }
  document.getElementById("val-mlcape").innerText = `${Math.round(resML.cape)} J/kg`;
  document.getElementById("val-mlcin").innerText = `${Math.round(resML.cin)} J/kg`;


  // MU (Most Unstable 300 hPa)
  let meilleurMU = { cape: -1, cin: 0, trace: Array.of() };
  for (let i = 0; i < niveaux.length; i++) {
    const n = niveaux.at(i);
    if (sol.pres - n.pres > 300) break;
    const essai = souleverParticule(niveaux, i, n.temp, isNaN(n.dwpt) ? n.temp : n.dwpt);
    if (essai.cape > meilleurMU.cape) meilleurMU = essai;
  }
  document.getElementById("val-mucape").innerText = `${Math.round(meilleurMU.cape)} J/kg`;
  document.getElementById("val-mucin").innerText = `${Math.round(meilleurMU.cin)} J/kg`;

  // 3b. DCAPE (Downdraft CAPE)
  const dcape = calculerDCAPE(niveaux);
  const rafaleEstimeeKmh = Math.round(Math.sqrt(2 * dcape) * 3.6 * 0.75); // facteur d'entraînement réel ~0.75
  document.getElementById("val-dcape").innerText = `${Math.round(dcape)} J/kg`;
  document.getElementById("val-rafale-max").innerText = dcape > 50 ? `~${rafaleEstimeeKmh} km/h` : "--";

  // Cinématique (Cisaillement & SRH Bunkers)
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

  // Gradient 700-500 hPa
  let n700 = null, n500 = null;
  for (let n of niveaux) {
    if (Math.abs(n.pres - 700) < 15) n700 = n;
    if (Math.abs(n.pres - 500) < 15) n500 = n;
  }
  if (n700 && n500) {
    const lapse = (n700.temp - n500.temp) / ((n500.alt - n700.alt) / 1000);
    document.getElementById("val-lapse").innerText = `${lapse.toFixed(1)} °C/km`;
  }

  // --- INDICES COMPOSITES SCP & STP (Formules NOAA / SPC) ---
  // 1. SCP (Supercell Composite Parameter)
  let termeShearSCP = 0;
  if (sh6 >= 10) {
    termeShearSCP = Math.min(sh6 / 20, 1.5);
  }
  let termeCinSCP = 1;
  if (meilleurMU.cin < -40) {
    termeCinSCP = -40 / meilleurMU.cin;
  }
  const scp = Math.max(0, (meilleurMU.cape / 1000) * (srh3 / 50) * termeShearSCP * termeCinSCP);
  document.getElementById("val-scp").innerText = scp.toFixed(1);

  // 2. STP (Significant Tornado Parameter - couches fixes)
  let termeLCL = 1;
  if (resSB.hLCL > 2000) termeLCL = 0;
  else if (resSB.hLCL > 1000) termeLCL = (2000 - resSB.hLCL) / 1000;

  let termeShearSTP = 0;
  if (sh6 >= 12.5) {
    termeShearSTP = Math.min(sh6 / 20, 1.5);
  }

  let termeCinSTP = 1;
  if (resSB.cin < -200) termeCinSTP = 0;
  else if (resSB.cin < -50) termeCinSTP = (200 + resSB.cin) / 150;

  const stp = Math.max(0, (resSB.cape / 1500) * termeLCL * (srh1 / 150) * termeShearSTP * termeCinSTP);
  document.getElementById("val-stp").innerText = stp.toFixed(1);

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

  return { mu: meilleurMU, rm: vecteurRM };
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
  } else if ((p.muCape >= 1000 && p.sh6 >= 15) || p.muCape >= 1800 || p.scp >= 2 || p.stp >= 0.5) {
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

function calculerDCAPE(niveaux) {
  const sol = niveaux.at(0);
  let idxMilieuMeilleur = -1;
  let minThetaE = Infinity;
  let tDepart = 0, tdDepart = 0;

  // 1. Recherche de la tranche de 100 hPa ayant la Theta-e minimale (entre 100 et 400 hPa AGL)
  for (let i = 1; i < niveaux.length - 1; i++) {
    const nBase = niveaux.at(i);
    const dpSol = sol.pres - nBase.pres;
    if (dpSol < 100) continue;
    if (dpSol > 400) break;

    let sumThetaE = 0, sumT = 0, sumTd = 0, poids = 0;
    let idxMilieu = i;
    const pCibleMilieu = nBase.pres - 50;

    for (let j = i; j < niveaux.length - 1; j++) {
      const n1 = niveaux.at(j), n2 = niveaux.at(j + 1);
      if (Math.abs(n1.pres - pCibleMilieu) < Math.abs(niveaux.at(idxMilieu).pres - pCibleMilieu)) {
        idxMilieu = j;
      }
      if (nBase.pres - n1.pres >= 100) break;

      const dp = n1.pres - Math.max(n2.pres, nBase.pres - 100);
      if (dp > 0 && !isNaN(n1.temp) && !isNaN(n1.dwpt)) {
        const pMoy = (n1.pres + n2.pres) / 2;
        const tMoy = (n1.temp + n2.temp) / 2;
        const tdMoy = Math.min(tMoy, (n1.dwpt + (isNaN(n2.dwpt) ? n2.temp : n2.dwpt)) / 2);

        const e = 6.112 * Math.exp((17.67 * tdMoy) / (tdMoy + 243.5));
        const r = (0.62197 * e) / Math.max(1, pMoy - e);
        const tK = tMoy + 273.15;
        const theta = tK * Math.pow(1000 / pMoy, 0.2854 * (1 - 0.28 * r));
        const thetaE = theta * Math.exp(((3376 / (tdMoy + 273.15)) - 2.54) * r * (1 + 0.81 * r));

        sumThetaE += thetaE * dp;
        sumT += tMoy * dp;
        sumTd += tdMoy * dp;
        poids += dp;
      }
    }

    if (poids > 50) {
      const thetaEMoy = sumThetaE / poids;
      if (thetaEMoy < minThetaE) {
        minThetaE = thetaEMoy;
        idxMilieuMeilleur = idxMilieu;
        tDepart = sumT / poids;
        tdDepart = sumTd / poids;
      }
    }
  }

  if (idxMilieuMeilleur <= 0) return 0;

  // 2. Descente saturée depuis le MILIEU exact de la tranche (idxMilieuMeilleur) jusqu'au sol
  const presDepart = niveaux.at(idxMilieuMeilleur).pres;
  let tParc = tempThermometreMouille(tDepart, tdDepart, presDepart);
  let dcape = 0;

  for (let i = idxMilieuMeilleur; i > 0; i--) {
    const n1 = niveaux.at(i);
    const n2 = niveaux.at(i - 1);
    const dz = n1.alt - n2.alt;
    if (dz <= 0) continue;

    const pMoy = (n1.pres + n2.pres) / 2;
    const tK = tParc + 273.15;
    const es = 6.112 * Math.exp((17.67 * tParc) / (tParc + 243.5));
    const rs = (0.62197 * es) / Math.max(1, pMoy - es);
    const lv = 2.501e6 - 2370 * tParc;
    const gammaS = (9.80665 * (1 + (lv * rs) / (287.05 * tK))) /
                   (1005.7 + (lv * lv * rs * 0.62197) / (287.05 * tK * tK));

    tParc += (gammaS * dz) / 1000;

    const tEnvK = n2.temp + 273.15;
    const tParcK = tParc + 273.15;

    if (tParcK < tEnvK) {
      dcape += 9.80665 * ((tEnvK - tParcK) / tEnvK) * dz;
    }
  }

  return dcape;
}
