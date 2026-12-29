// O modelo de pesquisa que o Immich traz por omissão foi treinado em inglês e percebe mal português.
// Traduzem-se as palavras mais comuns em álbuns de família; as que não estão aqui seguem como foram escritas.
const TABLE = `
árvore de natal=christmas tree|pai natal=santa claus|bolo de aniversário=birthday cake|bolo de anos=birthday cake|festa de anos=birthday party|festa de aniversário=birthday party|pôr do sol=sunset|por do sol=sunset|nascer do sol=sunrise|fogo de artifício=fireworks|fato de banho=swimsuit|cadeira de rodas=wheelchair|carrinho de bebé=baby stroller|parque infantil=playground|animal de estimação=pet|ano novo=new year|óculos de sol=sunglasses|vestido de noiva=wedding dress|em grupo=group photo|foto de grupo=group photo|ar livre=outdoors
praia=beach|mar=sea|oceano=ocean|onda=wave|areia=sand|piscina=swimming pool|rio=river|lago=lake|cascata=waterfall|barco=boat|navio=ship|ilha=island|porto=harbour|ponte=bridge|farol=lighthouse
montanha=mountain|serra=mountains|floresta=forest|bosque=forest|árvore=tree|flor=flower|jardim=garden|parque=park|campo=countryside|quinta=farm|vinha=vineyard|relva=grass|folha=leaf|céu=sky|nuvem=cloud|sol=sun|lua=moon|estrela=star|neve=snow|chuva=rain|nevoeiro=fog|arco-íris=rainbow|noite=night|dia=day|verão=summer|inverno=winter|outono=autumn|primavera=spring
cidade=city|rua=street|praça=square|aldeia=village|casa=house|prédio=building|edifício=building|igreja=church|castelo=castle|museu=museum|estátua=statue|torre=tower|escola=school|sala=living room|cozinha=kitchen|quarto=bedroom|restaurante=restaurant|café=coffee|loja=shop|mercado=market|hotel=hotel|estádio=stadium|estrada=road|varanda=balcony|janela=window|porta=door|escada=stairs|telhado=roof|fonte=fountain
carro=car|mota=motorcycle|moto=motorcycle|bicicleta=bicycle|comboio=train|avião=airplane|aeroporto=airport|autocarro=bus|camião=truck|trator=tractor|elétrico=tram|autocaravana=camper van|tenda=tent|campismo=camping
cão=dog|cadela=dog|cachorro=puppy|gato=cat|gata=cat|gatinho=kitten|pássaro=bird|cavalo=horse|vaca=cow|ovelha=sheep|cabra=goat|burro=donkey|porco=pig|galinha=chicken|galo=rooster|pato=duck|peixe=fish|coelho=rabbit|borboleta=butterfly|abelha=bee|animal=animal|jardim zoológico=zoo
bebé=baby|criança=child|crianças=children|menino=boy|menina=girl|rapaz=boy|rapariga=girl|homem=man|mulher=woman|avó=grandmother|avô=grandfather|avós=grandparents|família=family|mãe=mother|pai=father|pais=parents|filho=son|filha=daughter|tio=uncle|tia=aunt|neto=grandson|neta=granddaughter|amigo=friend|casal=couple|irmão=brother|irmã=sister|primo=cousin|grupo=group|pessoa=person|multidão=crowd|retrato=portrait|selfie=selfie
sorriso=smile|sorrir=smiling|rir=laughing|chorar=crying|abraço=hug|abraçar=hugging|beijo=kiss|dormir=sleeping|comer=eating|beber=drinking|dançar=dancing|cantar=singing|correr=running|saltar=jumping|nadar=swimming|brincar=playing|jogar=playing|ler=reading|cozinhar=cooking|caminhar=walking|caminhada=hiking|passear=walking|conduzir=driving|mergulhar=diving|esquiar=skiing|pescar=fishing|trabalhar=working
festa=party|aniversário=birthday|anos=birthday|casamento=wedding|noiva=bride|noivo=groom|noivos=bride and groom|batizado=baptism|comunhão=first communion|natal=christmas|páscoa=easter|carnaval=carnival costume|finalista=graduation|formatura=graduation|concerto=concert|palco=stage|espetáculo=show|dança=dance|música=music|missa=church ceremony|desfile=parade|presente=gift|prenda=gift|balão=balloon|vela=candle|brinde=toast with glasses|férias=vacation|viagem=travel|piquenique=picnic|churrasco=barbecue
comida=food|jantar=dinner|almoço=lunch|pequeno-almoço=breakfast|mesa=table|bolo=cake|gelado=ice cream|pão=bread|fruta=fruit|maçã=apple|laranja=orange|morango=strawberry|melancia=watermelon|uva=grape|vinho=wine|cerveja=beer|copo=glass|garrafa=bottle|carne=meat|marisco=seafood|sopa=soup|salada=salad|queijo=cheese|chocolate=chocolate|doce=dessert|sobremesa=dessert
futebol=football|bola=ball|jogo=game|desporto=sport|surf=surfing|ténis=tennis|ginásio=gym|corrida=race|medalha=medal|equipa=team|brinquedo=toy|boneca=doll|baloiço=swing|escorrega=slide|trampolim=trampoline|livro=book|guitarra=guitar|piano=piano|telemóvel=smartphone|computador=computer|televisão=television
vestido=dress|camisa=shirt|camisola=sweater|casaco=jacket|calças=trousers|chapéu=hat|boné=cap|óculos=glasses|sapato=shoe|sapatilha=sneaker|bota=boot|mochila=backpack|mala=suitcase|fato=suit|gravata=tie|máscara=mask|guarda-chuva=umbrella|guarda-sol=beach umbrella|cama=bed|sofá=sofa|cadeira=chair|banco=bench|fogueira=campfire|lareira=fireplace|fogo=fire|luz=light|luzes=lights|sombra=shadow|cabelo=hair|barba=beard|tosquia=haircut|mão=hand|pé=foot
branco=white|preto=black|vermelho=red|azul=blue|verde=green|amarelo=yellow|cor-de-rosa=pink|rosa=pink|roxo=purple|castanho=brown|cinzento=grey|dourado=golden|grande=big|pequeno=small|velho=old|antigo=vintage|novo=new|colorido=colourful|preto e branco=black and white photo
com=with|sem=without|na=on|no=on|nas=on|nos=on|em=in|de=of|do=of|da=of|dos=of|das=of|e=and|ou=or|à=at|ao=at|a=|o=|as=|os=|um=a|uma=a|uns=|umas=|ao pé de=near|dentro de=inside|debaixo de=under|à frente de=in front of`;

export const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const pairs = TABLE.trim().split(/[|\n]/).map((x) => x.split('=') as [string, string]);
const exact = new Map(pairs), words = new Map(pairs.map(([pt, en]) => [plain(pt), en])); // "avó" e "avô" só se distinguem com acentos
const LONGEST = Math.max(...[...words.keys()].map((k) => k.split(' ').length));

/** Formas no singular e no masculino, da mais provável para a menos. */
function forms(w: string) {
  const out = [w];
  if (w.endsWith('oes') || w.endsWith('aes')) out.push(`${w.slice(0, -3)}ao`);
  if (w.endsWith('ais')) out.push(`${w.slice(0, -2)}l`);
  if (w.endsWith('ns')) out.push(`${w.slice(0, -2)}m`);
  if (w.endsWith('es')) out.push(w.slice(0, -2));
  if (w.endsWith('s')) out.push(w.slice(0, -1));
  for (const x of [...out]) if (x.endsWith('a')) out.push(`${x.slice(0, -1)}o`);
  return out;
}

/**
 * Quem usa a aplicação em inglês também pode escrever em português, mas aí só conta o que não se confunde com inglês:
 * expressões, palavras com acento e palavras inteiras com mais de três letras. "no", "as" ou "gala" ficam como estão.
 */
const english = new Set(pairs.flatMap(([, en]) => en.split(' ')));
const sure = (said: string, key: string) => said !== key || said.includes(' ') || (said.length > 3 && !english.has(said));

export function translate(q: string, lang: 'en' | 'pt' = 'pt') {
  const list = q.trim().split(/\s+/), out: string[] = [];
  for (let i = 0; i < list.length;) {
    let n = Math.min(LONGEST, list.length - i), hit: string | undefined;
    for (; n > 0; n--) {
      const said = list.slice(i, i + n).join(' ').toLowerCase().replace(/[.,;!?]+$/, ''), key = plain(said);
      hit = lang === 'en' && !sure(said, key) ? undefined : exact.get(said) ?? (n > 1 || (lang === 'en' && said === key) ? words.get(key) : forms(key).map((f) => words.get(f)).find((x) => x !== undefined));
      if (hit !== undefined) break;
    }
    out.push(hit ?? list[i]!);
    i += Math.max(1, n);
  }
  return out.filter(Boolean).join(' ') || q.trim();
}
