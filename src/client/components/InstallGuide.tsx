import { Icon } from './ui';

export const InstallSteps = ({ code }: { code?: string }) => (
  <ol className="steps">
    <li>
      <span>Tap <strong>Share</strong> <Icon name="share" size={18} /> in Safari. If you don't see it, tap <strong>•••</strong> first.</span>
    </li>
    <li><span>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</span></li>
    <li>
      <span>
        Open <strong>On Pace</strong> from your Home Screen
        {code ? <> and enter the code <strong className="code">{code}</strong></> : ' and sign in there'}.
      </span>
    </li>
  </ol>
);
