// Insights › Overview: someone new, whose agents have nothing yet ('none'), or a day or two of it and no
// week before ('few'). you: what server/insightsyou.js gives the page.
export function fresh(you) {
  const days = Object.keys(you.year?.agents || {}).length
  return !days && !you.last.agents.ms && !you.now.agents.ms ? 'none' : days <= 2 && !you.weeks.some((w) => w.agents > 0) && !you.last.agents.ms ? 'few' : null
}
