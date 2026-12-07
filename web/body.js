// Medidas corporais e sugestão de metas: regras puras, com a fonte de cada número.

/* ---------- Medidas ---------- */

// As nove medidas do guia oficial do P90X3 mais a frequência em repouso, em unidades brasileiras,
// e duas leituras de balança de bioimpedância. "min" e "max" só barram erro de digitação.
export const MEASURES = [
  { id: 'weight', label: 'Peso', unit: 'kg', min: 20, max: 400 },
  { id: 'fatPct', label: 'Gordura corporal', unit: '%', min: 2, max: 75 },
  { id: 'chest', label: 'Peito', unit: 'cm', min: 40, max: 250 },
  { id: 'waist', label: 'Cintura', unit: 'cm', min: 35, max: 250 },
  { id: 'hips', label: 'Quadril', unit: 'cm', min: 40, max: 250 },
  { id: 'thighR', label: 'Coxa direita', unit: 'cm', min: 20, max: 130 },
  { id: 'thighL', label: 'Coxa esquerda', unit: 'cm', min: 20, max: 130 },
  { id: 'armR', label: 'Braço direito', unit: 'cm', min: 10, max: 90 },
  { id: 'armL', label: 'Braço esquerdo', unit: 'cm', min: 10, max: 90 },
  { id: 'restHr', label: 'Frequência cardíaca em repouso', unit: 'bpm', min: 25, max: 220 },
  { id: 'muscle', label: 'Massa muscular', unit: 'kg', min: 5, max: 200 },
  { id: 'visceral', label: 'Gordura visceral', unit: 'nível', min: 1, max: 60 },
];

const r = (v, d) => Number(v.toFixed(d));

// Calculadas a partir das medidas do mesmo dia e da altura do perfil.
export const DERIVED = [
  { id: 'bmi', label: 'IMC', unit: 'kg/m²', calc: (m, h) => (m.weight && h ? r(m.weight / (h / 100) ** 2, 1) : null) },
  { id: 'fatKg', label: 'Massa gorda', unit: 'kg', calc: (m) => (m.weight && m.fatPct ? r((m.weight * m.fatPct) / 100, 1) : null) },
  { id: 'lean', label: 'Massa livre de gordura', unit: 'kg', calc: (m) => (m.weight && m.fatPct ? r(m.weight * (1 - m.fatPct / 100), 1) : null) },
  { id: 'whtr', label: 'Cintura ÷ altura', unit: '', digits: 2, calc: (m, h) => (m.waist && h ? r(m.waist / h, 2) : null) },
];
export const INDICATORS = [...MEASURES, ...DERIVED];
export const INDICATOR = Object.fromEntries(INDICATORS.map((i) => [i.id, i]));

export const valueOf = (id, m, height) => (INDICATOR[id].calc ? INDICATOR[id].calc(m, height) : m[id] ?? null);

export const bodySeries = (body, id, height) => body.map((m) => ({ date: m.date, value: valueOf(id, m, height) }))
  .filter((p) => p.value !== null).sort((a, b) => (a.date < b.date ? -1 : 1));

export const latest = (body, id) => bodySeries(body, id).at(-1) ?? null;

/* ---------- Perfil ---------- */

export const SEXES = [['', 'Não informado'], ['M', 'Masculino'], ['F', 'Feminino']];
// FAO/OMS/UNU 2004, tabela 5.3: leve 1,40-1,69; ativo 1,70-1,99; vigoroso 2,00-2,40.
export const ACTIVITIES = [
  ['', 'Não informado'],
  ['1.4', 'Sedentário: quase o dia todo sentado'],
  ['1.6', 'Leve: caminha ou treina poucas vezes por semana'],
  ['1.75', 'Ativo: treina quase todo dia ou trabalha em pé'],
  ['2', 'Muito ativo: trabalho pesado ou treino intenso diário'],
];
export const emptyProfile = () => ({ sex: '', birthDate: '', height: 0, activity: '', objective: 'maintain' });

export function ageOn(birthDate, today) {
  if (!birthDate || birthDate > today) return null;
  return Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4)) - (today.slice(5) < birthDate.slice(5) ? 1 : 0);
}

/* ---------- Sugestão de metas ---------- */

export const SOURCES = [
  ['Proteína para quem treina (1,4 a 2,0 g/kg)', 'Posição da ISSN, 2017', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5477153/'],
  ['Proteína e ganho de massa (1,6 a 2,2 g/kg)', 'Meta-análise de Morton e colaboradores, 49 ensaios, 2018', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5867436/'],
  ['Ganho de massa: 10 a 20% acima da manutenção, gordura 0,5 a 1,5 g/kg', 'Revisão de Iraki e colaboradores, 2019', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6680710/'],
  ['Proteína no déficit: 2,3 a 3,1 g por kg de massa livre de gordura', 'Revisão de Helms e colaboradores, 2014', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4033492/'],
  ['Perda de peso: déficit de 500 a 750 kcal e calorias mínimas', 'Diretriz AHA/ACC/TOS, 2013', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5819889/'],
  ['Faixas para adultos: proteína 10 a 35%, carboidrato 45 a 65%, gordura 20 a 35%', 'National Academies (EUA), relatório de 2024', 'https://www.nationalacademies.org/read/27957/chapter/5'],
  ['Gordura até 30% da energia e pelo menos 25 g de fibra', 'OMS, 2023', 'https://www.who.int/news/item/17-07-2023-who-updates-guidelines-on-fats-and-carbohydrates'],
  ['Gasto em repouso', 'Equação de Mifflin-St Jeor, 1990', 'https://pubmed.ncbi.nlm.nih.gov/2305711/'],
  ['Comparação das equações de gasto em repouso', 'Revisão de Frankenfield e colaboradores, 2005', 'https://pubmed.ncbi.nlm.nih.gov/15883556/'],
  ['Níveis de atividade física', 'FAO/OMS/UNU, 2004', 'https://www.fao.org/4/y5686e/y5686e07.htm'],
];

// share: divisão de referência da energia, usada quando falta o peso. Fica dentro das faixas das National Academies.
// perKg: proteína por kg de peso. perLean: por kg de massa livre de gordura, quando a gordura corporal é conhecida.
export const OBJECTIVES = {
  loss: { label: 'Perder gordura', share: { protein: 0.3, carb: 0.45, fat: 0.25 }, perKg: 1.8, perLean: 2.3, range: 'ISSN: 1,4 a 2,0 g/kg. Em déficit, Helms: 2,3 a 3,1 g por kg de massa livre de gordura' },
  maintain: { label: 'Manter o peso', share: { protein: 0.2, carb: 0.5, fat: 0.3 }, perKg: 1.6, range: 'ISSN: 1,4 a 2,0 g/kg para quem treina' },
  gain: { label: 'Ganhar massa muscular', share: { protein: 0.2, carb: 0.55, fat: 0.25 }, perKg: 1.8, range: 'Morton e Iraki: 1,6 a 2,2 g/kg, com treino de força' },
};
const MAX_PROTEIN = 0.35;
const floorOf = (sex) => (sex === 'M' ? 1500 : 1200);

// Gasto diário e calorias para o objetivo. Devolve null se faltar algum dado.
export function estimateEnergy(profile, weight, objective, today) {
  const age = ageOn(profile.birthDate, today);
  if (!(weight > 0) || !profile.height || !profile.sex || !profile.activity || age === null || age < 18) return null;
  const rest = 10 * weight + 6.25 * profile.height - 5 * age + (profile.sex === 'M' ? 5 : -161);
  const total = rest * Number(profile.activity);
  let target = total;
  if (objective === 'gain') target = total * 1.1;
  if (objective === 'loss') target = Math.min(total, Math.max(total - 500, floorOf(profile.sex)));
  const ten = (v) => Math.round(v / 10) * 10;
  return { rest: ten(rest), total: ten(total), target: ten(target) };
}

// from: 'kcal', 'protein', 'carb' ou 'fat', com o valor informado pela pessoa.
// Devolve { error } ou { kcal, protein, carb, fat, fiber, pct, method, warnings }.
export function suggest({ objective, from, value, weight = null, fatPct = null, profile, today }) {
  const o = OBJECTIVES[objective];
  const age = ageOn(profile.birthDate, today);
  if (age !== null && age < 18) return { error: 'As referências usadas valem só para adultos. Para menores de 18 anos, procure um nutricionista ou pediatra.' };
  if (objective === 'loss' && weight && profile.height && weight / (profile.height / 100) ** 2 < 18.5) {
    return { error: 'Com esse peso e essa altura, o IMC já está abaixo de 18,5. O app não sugere metas para perder peso nesse caso. Procure um médico ou nutricionista.' };
  }
  if (!(value > 0)) return { error: '' };

  const fat = o.share.fat;
  const byLean = Boolean(o.perLean && weight && fatPct);
  const wanted = weight ? (byLean ? o.perLean * weight * (1 - fatPct / 100) : o.perKg * weight) : null;
  let kcal;
  let protein = wanted;
  let method = wanted === null ? 'share' : byLean ? 'lean' : 'weight';
  if (from === 'kcal') kcal = value;
  if (from === 'fat') kcal = (value * 9) / fat;
  if (from === 'carb') kcal = wanted === null ? (value * 4) / o.share.carb : (4 * (value + wanted)) / (1 - fat);
  if (from === 'protein') {
    // A proteína sozinha não define as calorias: usa a estimativa de gasto ou, sem ela, a divisão de referência.
    const energy = estimateEnergy(profile, weight, objective, today);
    kcal = energy ? energy.target : (value * 4) / o.share.protein;
    protein = value;
    method = energy ? 'fixed-energy' : 'fixed-share';
  }
  protein ??= (kcal * o.share.protein) / 4;
  let capped = false;
  if (from !== 'protein' && protein * 4 > kcal * MAX_PROTEIN) {
    if (from === 'carb') kcal = (value * 4) / (1 - fat - MAX_PROTEIN);
    protein = (kcal * MAX_PROTEIN) / 4;
    capped = true;
  }
  const g = { protein, fat: (kcal * fat) / 9 };
  g.carb = (kcal - g.protein * 4 - g.fat * 9) / 4;
  if (from !== 'kcal') g[from] = value;
  if (g.carb <= 0) return { error: 'Essa quantidade de proteína não cabe nas calorias estimadas. Informe um valor menor ou comece pelas calorias.' };
  // Dieta de muito baixa caloria: só com acompanhamento médico, segundo a diretriz AHA/ACC/TOS.
  if (kcal < 800) return { error: `O resultado seria de ${Math.round(kcal)} kcal por dia. Abaixo de 800 kcal, só com acompanhamento médico, e o app não sugere metas.` };

  const pct = { protein: (g.protein * 4) / kcal, carb: (g.carb * 4) / kcal, fat: (g.fat * 9) / kcal };
  const warnings = [];
  if (kcal < floorOf(profile.sex)) warnings.push(`Menos de ${floorOf(profile.sex)} kcal por dia fica abaixo do usual até em programas de perda de peso. Só siga com acompanhamento profissional.`);
  if (kcal > 5000) warnings.push('Mais de 5.000 kcal por dia é incomum. Confira o valor informado.');
  if (capped) warnings.push('A proteína foi limitada a 35% da energia, o teto da faixa para adultos.');
  if (pct.protein > MAX_PROTEIN + 0.001) warnings.push('A proteína passa de 35% da energia, o teto da faixa para adultos.');
  if (pct.protein < 0.0999) warnings.push('A proteína fica abaixo de 10% da energia, o piso da faixa para adultos.');
  if (pct.carb < 0.4499) warnings.push('O carboidrato fica abaixo de 45% da energia, o piso da faixa para adultos. É comum quando a proteína é alta.');
  if (pct.carb > 0.6501) warnings.push('O carboidrato passa de 65% da energia, o teto da faixa para adultos.');
  return {
    kcal: Math.round(kcal), protein: Math.round(g.protein), carb: Math.round(g.carb), fat: Math.round(g.fat), fiber: 25, pct, method, warnings,
  };
}
