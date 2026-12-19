import { Show } from 'solid-js';
import IconGithub from '../../../assets/icons/icon-github.svg';
import './homepage-trust-badges.css';

function GithubBadge() {
  return (
    <a
      class="homepage-github-badge"
      href="https://github.com/macro-inc/macro"
      target="_blank"
      rel="noreferrer"
      aria-label="Quewd on GitHub"
    >
      <strong>
        <IconGithub aria-hidden="true" />
      </strong>
      <span>Open source</span>
    </a>
  );
}

export function HomepageTrustBadges(props: { showGithub?: boolean }) {
  return (
    <div class="homepage-open-source-badges">
      <Show when={props.showGithub}>
        <GithubBadge />
      </Show>
    </div>
  );
}
