/*
 * The site's filesystem: folders, apps and pages for the prompt's ls / cd / run / help.
 * Every href is relative to the site root (no leading slash); pages resolve them from their
 * pageConfig.siteRoot. An app's path is <parent folder>/<name> and is what `run` accepts.
 */
window.siteMap = {
  homePage: 'home',
  pages: {
    home: { href: 'index.html', title: 'NeuralHijack home' },
    additionFacts: { href: 'math/addition/facts.html', title: 'Addition facts' },
    multiplicationFacts: { href: 'math/multiplication/facts.html', title: 'Multiplication facts' },
    normalPlot: { href: 'data/distributions/normal/plot.html', title: 'Normal distribution plot' },
    englishRain: { href: 'language/english/rain.html', title: 'Alphabet rain' },
    labFire: { href: 'lab/fire/index.html', title: 'Campfire' }
  },
  directories: {
    root: {
      parent: null,
      description: 'the top of the site',
      children: ['math', 'language', 'data', 'lab']
    },
    math: {
      parent: 'root',
      description: 'arithmetic practice and drills',
      children: ['math/addition', 'math/multiplication']
    },
    'math/addition': {
      parent: 'math',
      description: 'addition facts from 0 + 0 to 12 + 12',
      children: []
    },
    'math/multiplication': {
      parent: 'math',
      description: 'multiplication facts from 0 × 0 to 12 × 12',
      children: []
    },
    language: {
      parent: 'root',
      description: 'language study and typing games',
      children: ['language/english']
    },
    'language/english': {
      parent: 'language',
      description: 'english letters and words',
      children: []
    },
    data: {
      parent: 'root',
      description: 'data and statistics explorations',
      children: ['data/distributions']
    },
    'data/distributions': {
      parent: 'data',
      description: 'probability distributions',
      children: ['data/distributions/normal']
    },
    'data/distributions/normal': {
      parent: 'data/distributions',
      description: 'the normal (gaussian) distribution',
      children: []
    },
    lab: {
      parent: 'root',
      description: 'testbed: experiments and side projects',
      children: []
    }
  },
  apps: {
    additionFacts: {
      path: 'math/addition/facts',
      parent: 'math/addition',
      pageId: 'additionFacts',
      href: 'math/addition/facts.html',
      aliases: ['addition'],
      description: 'timed addition facts drill'
    },
    multiplicationFacts: {
      path: 'math/multiplication/facts',
      parent: 'math/multiplication',
      pageId: 'multiplicationFacts',
      href: 'math/multiplication/facts.html',
      aliases: ['multiplication'],
      description: 'timed multiplication facts drill'
    },
    normalPlot: {
      path: 'data/distributions/normal/plot',
      parent: 'data/distributions/normal',
      pageId: 'normalPlot',
      href: 'data/distributions/normal/plot.html',
      aliases: ['normal'],
      description: 'sample a normal distribution and plot a histogram'
    },
    englishRain: {
      path: 'language/english/rain',
      parent: 'language/english',
      pageId: 'englishRain',
      href: 'language/english/rain.html',
      aliases: ['rain'],
      description: 'type the falling letters before they land'
    },
    labFire: {
      path: 'lab/fire',
      parent: 'lab',
      pageId: 'labFire',
      href: 'lab/fire/index.html',
      aliases: ['fire', 'campfire', 'yule'],
      description: 'a retro pixel campfire: toss logs on, or leave it as a yule log'
    }
  }
};
