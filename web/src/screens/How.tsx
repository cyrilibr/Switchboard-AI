import { DATA } from '../advisor/data'
import { Table } from '../ui'

const Out = ({ to, children }: { to: string; children: string }) => <a href={to} target="_blank" rel="noreferrer">{children}</a>

export function How() {
  const votes = DATA.benchmarks.filter((b) => b.unit === 'rating').length
  return (
    <div className="wrap page prose">
      <h1>How the Advisor chooses</h1>
      <p className="lede">Fixed rules, published test results and a small word model inside this page. Nothing you type leaves it.</p>
      <ol className="steps">
        <li><h2>It reads your request</h2><p>Keywords come first. If none fits, a small word model guesses one kind of task. The page shows what it understood, and you can change all of it.</p></li>
        <li><h2>It drops models that cannot do the job</h2><p>Wrong file types, too little room, no chat app, weights that cannot be downloaded, not in your stack, or only a test version. A limit that nobody has published does not count as enough.</p></li>
        <li><h2>It compares inside one test only</h2><p>Each kind of task has one main test, from <Out to="https://epoch.ai/benchmarks">Epoch AI</Out>, <Out to="https://livebench.ai">LiveBench</Out>, <Out to="https://arena.ai">Arena</Out> or <Out to="https://github.com/vectara/hallucination-leaderboard">Vectara</Out>. Results of different tests are never mixed. Each model counts at the highest effort that was measured, not at its best score.</p>
          <p>{votes} of the {DATA.benchmarks.length} tests are votes by visitors. Votes show what people prefer, not whether an answer is right. Researchers have argued that makers who try many versions there before a release gain an advantage (<Out to="https://arxiv.org/abs/2504.20879">paper</Out>). Arena says that the effect is small (<Out to="https://news.lmarena.ai/our-response">reply</Out>).</p></li>
        <li><h2>It names up to three</h2><p><i>Best supported</i> has the best result. <i>Balanced</i> is the cheapest that this test cannot tell from the best, and at most 10 points behind. <i>Low cost</i> is the cheapest within the points you would give up, usually 20.</p>
          <p>Where a test reports what its own runs cost, the choice uses that cost, because it includes hidden thinking. Otherwise it uses list prices, which leave thinking out.</p></li>
        <li><h2>Without a fitting test it does not rank</h2><p>Translation has none that covers current models. There the Advisor offers a new model from each third of the price range to try.</p></li>
      </ol>
      <section aria-labelledby="reads"><h2 id="reads">How often it reads a request correctly</h2>
        <p>We tested it on real chat requests that it had not seen, 300 in English and 143 in French, from <a href="https://huggingface.co/datasets/allenai/WildChat-1M" target="_blank" rel="noreferrer">WildChat-1M</a> by the Allen Institute for AI.</p>
        <Table caption="How often the reader was right" hideCaption rows={[['First kind named is right', 67, 54], ['Another kind named first', 23, 32], ['Nothing recognised', 10, 14]] as const} columns={[
          { head: 'Of 100 requests with a task', cell: (r) => r[0] }, { head: 'English', num: true, cell: (r) => r[1] }, { head: 'French', num: true, cell: (r) => r[2] },
        ]} />
        <p>When a keyword named the task it was right for 85 of 100 in English and 86 in French, and a guess for 68 and 46. Rarer kinds, such as images, documents or data, were right in fewer than half of the cases. An AI made the labels for this test, not people.</p>
      </section>
      <section aria-labelledby="holds"><h2 id="holds">Whether one test for each task helps</h2>
        <p>That is not shown yet. We compared the main tests with one general ranking, Arena's rating for all requests. For coding, research and images there is a second test by an organisation that made neither of the two, with 31 models in all. The main test agreed with it better than the general ranking did, in all three. With so few models this can be chance: the gain in rank correlation was 0.18, with a 95% range from -0.02 to 0.38.</p>
        <p>First place in a small test is uncertain too. We drew every score again within its margin of error, 1,000 times. For coding the same model came first in 22 of 100 draws, for images in all of them. That is why the Advisor says how many models are too close to tell apart.</p>
      </section>
      <section aria-labelledby="judged"><h2 id="judged">What is a judgement here</h2>
        <p>The choice of tests and the matching of tests to tasks are judgements, not measurements. An AI model made by Anthropic wrote most of this software under the owner's direction, and Anthropic's models are among those compared.</p>
        <p>Nobody has tested whether people who follow the Advisor get better answers. <a href="#/arena">Compare two answers</a> yourself, or use <a href="#/studio">Decision Studio</a> for work you repeat.</p>
        <p>All scores, prices and sources are on the <a href="#/models">Models page</a>.</p>
      </section>
    </div>
  )
}
