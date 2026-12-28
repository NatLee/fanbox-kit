/** Words that appear in saved files, in the language of the user. */
export interface Words {
  /** Names of the files themselves. */
  body: string;
  links: string;
  comments: string;

  image: string;
  file: string;
  notSaved: string;
  missing: string;
  originalPost: string;
  deletedUser: string;

  /** Names of archives with posts of many creators. */
  supporting: string;
  following: string;
}
