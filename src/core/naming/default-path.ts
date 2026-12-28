/** The templates in use until the user changes them. */
export const DEFAULT_NAMING = {
  images: '<creator.name>/<post.date:YYYY-MM-DD> <post.title>/<file.index:000>',
  others: '<creator.name>/<post.date:YYYY-MM-DD> <post.title>/<file.index:000> <file.name>',
} as const;
