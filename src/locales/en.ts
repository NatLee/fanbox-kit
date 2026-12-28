export const en = {
  'place.post': 'Save this post',
  'place.creator': 'Posts by {creator}',
  'place.tag': 'Posts tagged “{tag}”',
  'place.home': 'Your feeds',
  'place.supporting': 'Creators you support',
  'place.following': 'Creators you follow',
  'place.elsewhere': 'Nothing to save here',

  'scope.post': 'Post {post}',
  'scope.creator': 'Every post by {creator}',
  'scope.tag': 'Posts by {creator} tagged “{tag}”',
  'scope.supporting': 'Posts from every creator you support',
  'scope.following': 'Posts from every creator you follow',

  'summary.collecting': 'Reading the post…',
  'summary.saving': 'Saving {settled} of {total}',
  'summary.paused': 'Paused, continues in {time}',
  'summary.attention': 'Something needs your attention',

  'panel.title': 'FanboxKit',
  'panel.open': 'Open FanboxKit',
  'panel.close': 'Close',
  'panel.here': 'On this page',
  'panel.jobs': 'Saving',
  'panel.nothingHere': 'Open a post, a creator, or your home feed to see what can be saved.',
  'panel.notYet': 'Saving many posts at once is not available in this version yet.',

  'post.save': 'Save images, files and cover',

  'job.collecting': 'Reading the post from Fanbox. Keep this tab open.',
  'job.interrupted': 'The tab that was reading this post is gone. Save the post again to restart.',
  'job.stopped': 'Stopped.',
  'job.paused':
    'Fanbox did not answer as expected. To protect your account, the next attempt waits {time}.',
  'job.privateWindow':
    'Started in a private window. Files that need you to be signed in may fail there; use a normal window if they do.',
  'job.alreadyRunning': 'This post is already being saved.',
  'job.stop': 'Stop',
  'job.retry': 'Try failed files again',
  'job.dismiss': 'Remove from list',

  'note.locked':
    'You have no access to this post (plan from {fee} JPY). Only the public cover, if there is one, is saved.',
  'note.empty': 'This post contains no images or files.',
  'note.gone': 'Fanbox says that this post does not exist.',
  'note.login': 'Fanbox asks you to sign in. Sign in and save the post again.',
  'note.unreadable': 'The post has a format this version cannot read, so it was skipped.',
  'note.gaveUp': 'Fanbox did not answer after 5 attempts, so the post was skipped.',

  'file.waiting': 'Waiting',
  'file.retrying': 'Next attempt in {time}.',
  'file.done': 'Saved',
  'file.handed': 'Handed to the browser',
  'file.canceled': 'Stopped',

  'trouble.network': 'The connection failed.',
  'trouble.server': 'The server reported an error.',
  'trouble.forbidden': 'The server refused. You may be signed out, or sending too many requests.',
  'trouble.login': 'The server asks you to sign in.',
  'trouble.missing': 'The file does not exist on the server.',
  'trouble.disk': 'The file could not be written.',
  'trouble.refused': 'The browser refused to save the file.',
  'trouble.lost': 'Saving was interrupted too often.',

  'android.limits':
    'Firefox for Android cannot create folders, so folder names become part of the file name. Files are saved through a separate tab that has to stay open, and the browser may ask about each file.',
  'android.unconfirmed':
    'Firefox for Android does not tell extensions whether a file was really saved. Please check your downloads.',
  'android.openTab': 'Open the saving tab',

  'status.title': 'Extension status',
  'status.check': 'Run a check',
  'status.checking': 'Checking…',
  'status.good': 'Everything responds. Version {version}, {platform}.',
  'status.workshopBad': 'The background responds, but files cannot be prepared.',
  'status.failed': 'The check failed: {reason}',
  'status.stale': 'The extension was updated. Reload this page to keep using it.',

  'workshop.title': 'FanboxKit – saving',
  'workshop.idle': 'Nothing is waiting. You can close this tab.',
  'workshop.busy': 'Keep this tab open and in front until all files are handed to the browser.',
  'workshop.unused': 'This page is only used by Firefox for Android. You can close it.',
  'workshop.paused': 'Paused. The next file starts at {time}.',
  'workshop.ended': 'Not saved. The FanboxKit panel shows the reason.',
  'workshop.again': 'Save again',
  'workshop.againHint':
    'If the browser did not save a file, use “Save again” within 10 minutes, before the copy in this tab is removed.',
} as const;
