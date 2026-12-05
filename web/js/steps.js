// The prompt a reader pastes into Claude Code to carry on an open item; the item is model-written text and goes in verbatim.
export const nextStepPrompt = (item, locale) => (locale === 'vi' ? `Hãy làm tiếp việc còn dở của phiên trước: ${item}` : `Let's continue the open item from my last session: ${item}`);

export const shouldAskSteps = ({ ongoing, live }) => ongoing === true && live === true;
