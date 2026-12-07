# fitNutri

> [!WARNING]
> **Teste de conceito: não use a sério.** Este é um experimento pessoal de programação. Não deve ser usado para cuidar da saúde nem para tomar decisões sobre ela. Os valores nutricionais, as metas sugeridas, as medidas e os cálculos podem estar errados ou incompletos. O app não prescreve dieta. Não confie neles em caso de alergia, diabetes, doença renal, gestação, transtorno alimentar ou qualquer outra condição de saúde.
>
> Não é um dispositivo médico e não substitui médico, nutricionista, educador físico ou outro profissional. Não mude sua alimentação nem seus medicamentos por causa dele. É oferecido como está, sem nenhuma garantia. Quem decide usar assume os riscos.

Diário alimentar para Android, instalável pelo navegador (PWA). Funciona offline, sem conta nem servidor: os registros ficam só no aparelho.

- Busca local nos 597 alimentos da TACO, com medidas caseiras para os mais comuns
- Produtos industrializados pelo código de barras (digitado ou pela câmera) ou pelo nome, no Open Food Facts; depois de usados, ficam no aparelho
- Metas diárias, alimentos próprios, receitas, favoritos e cópia de outros dias
- Histórico com datas livres, médias, gráfico de 14 nutrientes e comparação entre períodos
- Exportação em CSV (por dia ou por alimento) e backup em JSON, salvo sozinho em Downloads no primeiro registro de cada dia

## Rodar e testar

```bash
python3 -m http.server 8001 --bind 127.0.0.1 --directory web   # abra http://127.0.0.1:8001/
python3 ferramentas/testar.py                                  # testes no Firefox, sem janela
```

Não há dependências nem etapa de compilação. No celular o app precisa de HTTPS; abrir pelo IP do computador na rede local não funciona.

## Publicar e instalar

Cada envio para a `main` que altere `web/` publica a pasta no GitHub Pages (`.github/workflows/publicar.yml`). No Android, abra <https://librarianbr.github.io/fitnutri/> no Chrome e escolha **Instalar app** no menu.

## Estrutura

| Caminho | Conteúdo |
| --- | --- |
| `web/` | O app: é a única pasta a publicar |
| `web/logic.js` | Regras puras: busca, somas, metas, histórico, CSV e validação do backup |
| `web/body.js` | Medidas corporais, gasto estimado e sugestão de metas, com a fonte de cada número |
| `web/app.js`, `web/charts.js` | Telas, eventos e gráficos |
| `web/off.js` | Consultas ao Open Food Facts: a única parte que usa a internet |
| `web/db.js` | IndexedDB, um registro por lançamento |
| `web/sw.js` | Uso offline. **Aumente `CACHE` a cada publicação** |
| `web/taco.json` | Base gerada por `ferramentas/gerar_taco.py`; não edite à mão |
| `dados/` | Tabelas de origem |

## Decisões

- **Dado ausente não é zero.** Na TACO, `Tr` e `NA` viram 0; `*` e vazio viram ausente. Totais com algum dado ausente levam `*`.
- **O passado não muda.** Cada registro guarda os valores nutricionais do momento, e cada meta vale a partir de uma data.
- **Médias** usam só dias com registro e deixam de fora o dia em andamento.
- **Medidas caseiras** foram ligadas à TACO manualmente (`MEDIDAS` em `gerar_taco.py`), porque os códigos das duas tabelas não coincidem. São aproximações.

## Sugestão de metas

O objetivo (perder gordura, manter ou ganhar massa) define a proteína por quilo e a gordura em % da energia; o carboidrato
fica com o restante. A conta pode começar pelas calorias ou por qualquer um dos três macros. Os estudos dão faixas: o valor
escolhido dentro de cada faixa é decisão do app. As fontes estão em `web/body.js` e na tela "Sugerir metas".
Não há sugestão para menores de 18 anos, para perder peso com IMC abaixo de 18,5 nem abaixo de 800 kcal por dia.

As medidas seguem a lista do guia oficial do P90X3 (gordura corporal, peso, peito, cintura, quadril, coxas, braços e
frequência em repouso), em kg e cm, mais massa muscular e gordura visceral de balança.

## Fontes

- Produtos industrializados: [Open Food Facts](https://world.openfoodfacts.org), licença ODbL. Dados colaborativos, sujeitos a erro.
- TACO, 4ª edição revisada e ampliada, NEPA/UNICAMP, 2011. Reprodução permitida com citação da fonte.
- Medidas caseiras: POF 2008-2009, IBGE, no CSV de [brolesi/taco](https://github.com/brolesi/taco) (MIT, ver `dados/LICENCA-brolesi-taco.txt`).
