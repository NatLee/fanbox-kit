export const FILE_TYPES = ['image', 'video', 'audio', 'archive', 'design', 'other'] as const;

export type FileType = (typeof FILE_TYPES)[number];

const EXTENSIONS: Record<Exclude<FileType, 'other'>, string> = {
  image: 'apng avif bmp gif heic heif jfif jpe jpeg jpg jxl png svg tif tiff webp',
  video: '3gp avi flv m2ts m4v mkv mov mp4 mpeg mpg ogv ts webm wmv',
  audio: 'aac aif aiff alac flac m4a mid midi mp3 oga ogg opus wav wma',
  archive: '7z bz2 cab gz lz lzh lzma rar tar tbz tgz txz xz zip zst',
  design:
    'afdesign afphoto afpub ai ase aseprite blend c4d clip csp fbx fla glb gltf indd kra lip ' +
    'mb max mdp obj ora prproj aep psb psd sai sai2 sketch skp spp stl vrm xcf xd ztl',
};

const TYPE_OF = new Map(
  Object.entries(EXTENSIONS).flatMap(([type, extensions]) =>
    extensions.split(/\s+/).map((extension) => [extension, type as FileType] as const),
  ),
);

export function fileTypeOf(extension: string): FileType {
  return TYPE_OF.get(extension.toLowerCase()) ?? 'other';
}
