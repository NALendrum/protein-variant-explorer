// Loading, error and empty states (CONSTRAINTS.md: no silent degradation).
//
// Every wait names its step, every failure says what to do next, and the
// first visit invites a click instead of showing a blank pane.

export interface FriendlyError {
  title: string;
  hint: string;
}

/** Sorts an exception into something a learner can act on. */
export function friendlyError(e: Error): FriendlyError {
  const msg = e.message ?? '';

  // Our own parser already speaks plainly: keep its advice.
  if (msg.startsWith('Try the form') || msg.includes("I couldn't read")) {
    return { title: 'That variant didn\u2019t parse', hint: msg };
  }

  // Wrong residue at that position: the message is itself the lesson.
  if (msg.includes("isn't") || msg.includes('is not') && msg.includes('position')) {
    return { title: 'The position doesn\u2019t match', hint: msg };
  }

  // A service answered with an error, or the network never connected.
  if (msg.includes('could not answer') || msg.includes('did not link') || msg.includes('found no protein-coding')) {
    return { title: 'A data service didn\u2019t answer', hint: msg };
  }
  if (e instanceof TypeError || /fetch|network/i.test(msg)) {
    return {
      title: 'A data service didn\u2019t answer',
      hint: 'Check your connection and try again \u2014 the public databases this tool asks can also be briefly down.',
    };
  }

  return {
    title: 'Something went wrong',
    hint: msg.length > 3 ? msg : 'Try again, or pick a variant from the gallery.',
  };
}

/** A named step while the public databases answer (they take seconds). */
export function loadingHtml(step: string): string {
  return `<div class="loading" role="status" aria-busy="true">
    <span class="spinner" aria-hidden="true"></span>
    <span>${step}</span>
  </div>`;
}

/** First visit: an invitation, not a blank pane. */
export function emptyStateHtml(): string {
  return `<div class="empty">
    <h2>Pick a variant to begin</h2>
    <p>Choose one from the gallery above \u2014 the sickle cell story is the best place to start \u2014
    or type a gene and change, like <b>TP53 R175H</b>.</p>
    <p class="empty-note">Everything here is for learning, built from public scientific databases.
    It can\u2019t tell you about your own health.</p>
  </div>`;
}
