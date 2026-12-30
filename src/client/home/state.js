/** The swap written in the bar of the home page. The sections below are drawn from it. */
export const H = {
  give: 'btc',
  want: 'sol',
  amt: '0.05',
  /** @type {{chain: string, amt: number, name: string}[] | null} payments of the best route found */
  legs: null,
  /** key of that route, so that the app opens on the same one */
  route: null,
  /** true once the visitor touched the bar */
  touched: false,
};
