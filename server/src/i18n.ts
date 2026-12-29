import type { FastifyRequest } from 'fastify';
import { env, type Lang } from './env.ts';

// O texto em inglês, tal como está no código, é a chave. Quem falta aqui sai em inglês (ver test/i18n.test.ts).
const pt: Record<string, string> = {
  'Session expired': 'Sessão expirada',
  'Administrators only': 'Só para administradores',
  'Story not found': 'Story não encontrada',
  'Not allowed': 'Sem permissão',
  'Group not found': 'Grupo não encontrado',
  'This group is protected by a password': 'Grupo protegido por password',
  'This story is protected by a password': 'Story protegida por password',
  'Invalid or reserved link': 'Link inválido ou reservado',
  'The story was changed in another window': 'A story foi alterada noutra janela',
  'Invalid block': 'Bloco inválido',
  'Wrong email or password': 'Email ou password errados',
  'Your account is still waiting for the administrator’s approval': 'A tua conta ainda espera aprovação do administrador',
  'Fill in your name and a valid email': 'Preenche o nome e um email válido',
  'The password needs at least 8 characters': 'A password precisa de pelo menos 8 caracteres',
  'There’s already an account with that email': 'Já existe uma conta com esse email',
  'User not found': 'Utilizador não encontrado',
  'You can’t delete your own account': 'Não podes eliminar a tua própria conta',
  'This story doesn’t accept contributions': 'Esta story não aceita contribuições',
  'Upload not found': 'Envio não encontrado',
  'Only photos and videos are accepted': 'Só são aceites fotos e vídeos',
  'Empty file': 'Ficheiro vazio',
  'The file is too large (maximum {n} MB)': 'Ficheiro demasiado grande (máximo {n} MB)',
  'Part out of order': 'Parte fora de ordem',
  'Part too large': 'Parte demasiado grande',
  'The upload is incomplete': 'O envio ficou incompleto',
  'Contribution not found': 'Contribuição não encontrada',
  'Invalid status': 'Estado inválido',
  'Missing list': 'Lista em falta',
  'Choose a name with at least two letters': 'Escolhe um nome com pelo menos duas letras',
  'There’s already a group with that link': 'Já existe um grupo com esse link',
  'Invalid link': 'Link inválido',
  'That link is already in use': 'Esse link já está em uso',
  'Comment not found': 'Comentário não encontrado',
  'This photo isn’t part of the story': 'Esta foto não faz parte da story',
  'Wrong password': 'Password errada',
  'This person isn’t in the story': 'Pessoa fora desta story',
  'Write your name and the comment': 'Escreve o teu nome e o comentário',
  'Missing visitor': 'Visitante em falta',
  'Not found': 'Não encontrado',
  'Publish the story first': 'Publica a story primeiro',
  'This person isn’t in the group': 'Pessoa fora deste grupo',
  'Type what you’re looking for or choose a person': 'Escreve o que procuras ou escolhe uma pessoa',
  'Give the story a title': 'Dá um título à story',
  'The title is required': 'O título é obrigatório',
  'Invalid sync mode': 'Modo de sincronização inválido',
  'Set a password before accepting contributions': 'Define uma password antes de aceitar contribuições',
  'Missing blocks': 'Blocos em falta',
  'Choose at least one album': 'Escolhe pelo menos um álbum',
  'The chosen albums have no photos': 'Os álbuns escolhidos não têm fotos',
  'This browser doesn’t support notifications': 'Este browser não permite avisos',
  'No more notifications can be turned on here': 'Já não é possível receber mais avisos aqui',
  'Immich didn’t respond as expected': 'O Immich não respondeu como esperado',
  'Too many requests. Wait a few minutes and try again.': 'Demasiados pedidos. Espera uns minutos e tenta de novo.',
  'Invalid request': 'Pedido inválido',
  'Unexpected server error': 'Erro inesperado no servidor',
  // Pré-visualização de links
  'Stories shared with {name}': 'Stories partilhadas com {name}',
  // Avisos
  '1 new photo': '1 foto nova',
  '{n} new photos': '{n} fotos novas',
  '1 new video': '1 vídeo novo',
  '{n} new videos': '{n} vídeos novos',
  '{n} new photos and videos': '{n} fotos e vídeos novos',
  'New story: {title}': 'Nova story: {title}',
  '{news} in {title}': '{news} em {title}',
  'and {n} more': 'e mais {n}',
  // Álbum criado no Immich
  'Photos sent by guests through Memoire': 'Contribuições de convidados via Memoire',
};

export type Vars = Record<string, string | number>;
export const t = (lang: Lang, key: string, vars: Vars = {}) => ((lang === 'pt' && pt[key]) || key).replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all));
export const readLang = (x: unknown): Lang | undefined => (/^\s*(en|pt)\b/i.exec(String(x ?? ''))?.[1]!.toLowerCase() as Lang | undefined);
/** A língua que a aplicação escolheu; fora dela, a primeira que o browser pede; senão a do servidor. */
export const langOf = (req: FastifyRequest): Lang =>
  readLang(req.headers['x-lang']) ?? String(req.headers['accept-language'] ?? '').split(',').map(readLang).find(Boolean) ?? env.lang;
