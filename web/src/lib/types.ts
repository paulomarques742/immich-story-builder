export type User = { id: string; email: string; name: string; role: 'admin' | 'editor'; created_at: string };
import type { Detail, Place } from '../../../server/src/lib/places.ts';
export type ThemeId = 'ecra' | 'album' | 'percurso' | 'revista' | 'cinema' | 'galeria' | 'festa';
export type Tone = { bg: string; ink: string; accent: string; title?: string; onAccent?: string };
// `tones` são as cores escolhidas à mão; valem quando a paleta é 'custom' e guardam-se quando se volta a uma sugestão.
export type ThemeConfig = { id: ThemeId; palette: string; accent: string | null; tones?: Tone[] };
export type Marker = { lat: number; lng: number; label?: string };
export type Content = {
  asset_id?: string; asset_ids?: string[]; title?: string; caption?: string; captions?: Record<string, string>; eyebrow?: string; overlay?: boolean; height?: string;
  columns?: number; gap?: string; aspect?: string; layout?: string; markdown?: string; align?: 'left' | 'center' | 'right'; max_width?: string; quote?: string; author?: string;
  mode?: 'manual' | 'auto'; lat?: number | null; lng?: number | null; zoom?: number; label?: string; skin?: string; map_center?: [number, number]; resolved_markers?: Marker[];
  show_route?: boolean; source?: 'story' | 'chosen'; detail?: Detail; places?: Place[]; route?: number[]; route_color?: string; autoplay?: boolean; loop?: boolean; style?: string;
};
export type BlockType = 'hero' | 'grid' | 'text' | 'quote' | 'map' | 'video' | 'divider' | 'spacer';
export type Block = { id: string; type: BlockType; content: Content };
export type Meta = { type: string; w: number | null; h: number | null; color: string | null; at: string | null; lat: number | null; lng: number | null; city: string | null; country: string | null; duration: number | null };
export type MetaMap = Record<string, Meta>;
export type Story = {
  id: string; slug: string; title: string; description: string | null; cover_asset_id: string | null; has_password: boolean; published: boolean; contributions_enabled: boolean;
  theme: unknown; immich_album_ids: string[]; sync_mode: 'notify' | 'auto' | 'manual'; updated_at: string; created_at: string; rev: number;
  cover?: string | null; pending_sync?: number; pending_contributions?: number;
};
export type PublicStory = { slug: string; title: string; theme: unknown; has_password: boolean; description: string | null; cover_asset_id: string | null; published: boolean; contributions: boolean; can_edit: string | null };
export type Group = { id: string; slug: string; name: string; description: string | null; has_password: boolean; story_ids: string[] };
export type Comment = { id: string; author_name: string; body: string; created_at: string };
export type LibAsset = { id: string; type: string; at: string | null; favorite?: boolean; duration?: string | null };
export type Album = { id: string; name: string; count: number; cover: string | null };
export type Contribution = { id: string; immich_asset_id: string | null; original_name: string; mime_type: string; uploader_name: string | null; status: 'pending' | 'approved' | 'rejected'; uploaded_at: string };
