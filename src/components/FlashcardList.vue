<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

type Flashcard = {
  id: number
  subject: string
  question: string
  answer: string
  difficultyLevel: string
}

type CardProgress = {
  attempts: number
  remembered: number
  reviewAgain: number
  lastReviewed: string | null
}

type ProgressById = Record<number, CardProgress>
type View = 'cards' | 'study' | 'quiz' | 'progress'

const API_URL = 'https://flashcardbackend-ddkh.onrender.com'
const PROGRESS_KEY = 'flashlearn-progress'

const flashcards = ref<Flashcard[]>([])
const progress = ref<ProgressById>({})

const subject = ref('')
const question = ref('')
const answer = ref('')
const difficultyLevel = ref('Medium')

const subjectFilter = ref('Alle')
const difficultyFilter = ref('Alle')
const activeView = ref<View>('cards')

const loading = ref(true)
const saving = ref(false)
const error = ref('')
const success = ref('')

// Übungsmodus
const studyIndex = ref(0)
const answerVisible = ref(false)
const studyFinished = ref(false)

// Quiz
const quizCards = ref<Flashcard[]>([])
const quizIndex = ref(0)
const quizScore = ref(0)
const quizOptions = ref<string[]>([])
const quizAnswer = ref('')
const quizAnswered = ref(false)
const quizFinished = ref(false)

function readProgress(): ProgressById {
  try {
    const savedProgress = localStorage.getItem(PROGRESS_KEY)
    return savedProgress ? (JSON.parse(savedProgress) as ProgressById) : {}
  } catch {
    return {}
  }
}

watch(
  progress,
  (newProgress) => {
    try {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(newProgress))
    } catch {
      // Die App funktioniert auch, wenn der Browser localStorage nicht zulässt.
    }
  },
  { deep: true },
)

const subjects = computed(() => {
  return [...new Set(flashcards.value.map((card) => card.subject))].sort()
})

const filteredCards = computed(() => {
  return flashcards.value.filter((card) => {
    const matchesSubject = subjectFilter.value === 'Alle' || card.subject === subjectFilter.value
    const matchesDifficulty =
      difficultyFilter.value === 'Alle' || card.difficultyLevel === difficultyFilter.value

    return matchesSubject && matchesDifficulty
  })
})

const currentStudyCard = computed(() => {
  return filteredCards.value[studyIndex.value] ?? null
})

const currentQuizCard = computed(() => {
  return quizCards.value[quizIndex.value] ?? null
})

const progressSummary = computed(() => {
  const values = Object.values(progress.value)
  const attempts = values.reduce((sum, item) => sum + item.attempts, 0)
  const remembered = values.reduce((sum, item) => sum + item.remembered, 0)
  const practicedCards = flashcards.value.filter(
    (card) => (progress.value[card.id]?.attempts ?? 0) > 0,
  ).length

  return {
    attempts,
    remembered,
    practicedCards,
    correctPercent: attempts === 0 ? 0 : Math.round((remembered / attempts) * 100),
  }
})

function cardProgress(cardId: number): CardProgress {
  return (
    progress.value[cardId] ?? {
      attempts: 0,
      remembered: 0,
      reviewAgain: 0,
      lastReviewed: null,
    }
  )
}

async function loadFlashcards() {
  loading.value = true
  error.value = ''

  try {
    const response = await fetch(`${API_URL}/flashcards`)

    if (!response.ok) {
      throw new Error('Fehler beim Laden')
    }

    flashcards.value = (await response.json()) as Flashcard[]
  } catch {
    error.value = 'Die Lernkarten konnten nicht geladen werden.'
  } finally {
    loading.value = false
  }
}

async function addFlashcard() {
  saving.value = true
  error.value = ''
  success.value = ''

  try {
    const response = await fetch(`${API_URL}/flashcards`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        subject: subject.value,
        question: question.value,
        answer: answer.value,
        difficultyLevel: difficultyLevel.value,
      }),
    })

    if (!response.ok) {
      throw new Error('Fehler beim Speichern')
    }

    const savedFlashcard = (await response.json()) as Flashcard
    flashcards.value.unshift(savedFlashcard)

    subject.value = ''
    question.value = ''
    answer.value = ''
    difficultyLevel.value = 'Medium'
    success.value = 'Die Lernkarte wurde gespeichert.'
  } catch {
    error.value = 'Die Lernkarte konnte nicht gespeichert werden.'
  } finally {
    saving.value = false
  }
}

function recordAnswer(cardId: number, remembered: boolean) {
  const previous = cardProgress(cardId)

  progress.value[cardId] = {
    attempts: previous.attempts + 1,
    remembered: previous.remembered + (remembered ? 1 : 0),
    reviewAgain: previous.reviewAgain + (remembered ? 0 : 1),
    lastReviewed: new Date().toISOString(),
  }
}

function startStudy() {
  error.value = ''
  studyIndex.value = 0
  answerVisible.value = false
  studyFinished.value = false
  activeView.value = 'study'

  if (filteredCards.value.length === 0) {
    error.value = 'Für diese Auswahl gibt es keine Lernkarten.'
  }
}

function finishStudyCard(remembered: boolean) {
  if (!currentStudyCard.value) return

  recordAnswer(currentStudyCard.value.id, remembered)
  answerVisible.value = false

  if (studyIndex.value + 1 >= filteredCards.value.length) {
    studyFinished.value = true
  } else {
    studyIndex.value += 1
  }
}

function shuffle<T>(items: T[]): T[] {
  const shuffledItems = [...items]

  for (let index = shuffledItems.length - 1; index > 0; index -= 1) {
    const otherIndex = Math.floor(Math.random() * (index + 1))
    const currentItem = shuffledItems[index]!
    shuffledItems[index] = shuffledItems[otherIndex]!
    shuffledItems[otherIndex] = currentItem
  }

  return shuffledItems
}

function makeQuizOptions(correctCard: Flashcard): string[] {
  const otherAnswers = filteredCards.value
    .filter((card) => card.id !== correctCard.id)
    .map((card) => card.answer)
    .filter((otherAnswer) => otherAnswer !== correctCard.answer)

  const uniqueWrongAnswers = [...new Set(otherAnswers)].slice(0, 3)
  return shuffle([correctCard.answer, ...uniqueWrongAnswers])
}

function startQuiz() {
  error.value = ''
  activeView.value = 'quiz'

  if (filteredCards.value.length < 2) {
    quizCards.value = []
    error.value = 'Für ein Quiz brauchst du mindestens zwei passende Lernkarten.'
    return
  }

  quizCards.value = shuffle(filteredCards.value).slice(0, Math.min(5, filteredCards.value.length))
  quizIndex.value = 0
  quizScore.value = 0
  quizAnswer.value = ''
  quizAnswered.value = false
  quizFinished.value = false

  const firstCard = quizCards.value[0]
  if (firstCard) {
    quizOptions.value = makeQuizOptions(firstCard)
  }
}

function submitQuizAnswer(selectedAnswer: string) {
  if (quizAnswered.value || !currentQuizCard.value) return

  quizAnswer.value = selectedAnswer
  quizAnswered.value = true

  const isCorrect = selectedAnswer === currentQuizCard.value.answer
  if (isCorrect) {
    quizScore.value += 1
  }

  recordAnswer(currentQuizCard.value.id, isCorrect)
}

function nextQuizQuestion() {
  if (quizIndex.value + 1 >= quizCards.value.length) {
    quizFinished.value = true
    return
  }

  quizIndex.value += 1
  quizAnswer.value = ''
  quizAnswered.value = false

  const nextCard = quizCards.value[quizIndex.value]
  if (nextCard) {
    quizOptions.value = makeQuizOptions(nextCard)
  }
}

onMounted(() => {
  progress.value = readProgress()
  void loadFlashcards()
})
</script>

<template>
  <section class="flashlearn">
    <p>Erstelle Lernkarten, übe sie und beobachte deinen Lernfortschritt.</p>

    <nav class="navigation" aria-label="FlashLearn-Bereiche">
      <button
        type="button"
        :class="{ active: activeView === 'cards' }"
        @click="activeView = 'cards'"
      >
        Lernkarten
      </button>
      <button type="button" :class="{ active: activeView === 'study' }" @click="startStudy">
        Üben
      </button>
      <button type="button" :class="{ active: activeView === 'quiz' }" @click="startQuiz">
        Quiz starten
      </button>
      <button
        type="button"
        :class="{ active: activeView === 'progress' }"
        @click="activeView = 'progress'"
      >
        Fortschritt
      </button>
    </nav>

    <p v-if="loading">Lernkarten werden geladen …</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="success" class="success" role="status">{{ success }}</p>

    <div v-if="activeView !== 'progress'" class="filters">
      <label>
        Fach filtern
        <select v-model="subjectFilter">
          <option>Alle</option>
          <option v-for="item in subjects" :key="item">{{ item }}</option>
        </select>
      </label>

      <label>
        Schwierigkeit filtern
        <select v-model="difficultyFilter">
          <option>Alle</option>
          <option>Einfach</option>
          <option>Medium</option>
          <option>Hard</option>
        </select>
      </label>
    </div>

    <div v-if="activeView === 'cards'">
      <h2>Neue Lernkarte</h2>

      <form class="card-form" @submit.prevent="addFlashcard">
        <label>
          Fach
          <input v-model="subject" required />
        </label>

        <label>
          Frage
          <input v-model="question" required />
        </label>

        <label>
          Antwort
          <textarea v-model="answer" required />
        </label>

        <label>
          Schwierigkeit
          <select v-model="difficultyLevel">
            <option>Einfach</option>
            <option>Medium</option>
            <option>Hard</option>
          </select>
        </label>

        <button type="submit" :disabled="saving">
          {{ saving ? 'Wird gespeichert …' : 'Lernkarte speichern' }}
        </button>
      </form>

      <h2>Beispiel-Lernkarten</h2>
      <p v-if="!loading && filteredCards.length === 0">Keine Lernkarten für diese Auswahl.</p>

      <article v-for="card in filteredCards" :key="card.id" class="card">
        <p class="meta">{{ card.subject }} · {{ card.difficultyLevel }}</p>
        <h3>{{ card.question }}</h3>
        <p><strong>Antwort:</strong> {{ card.answer }}</p>
        <p>
          Geübt: {{ cardProgress(card.id).attempts }} mal · Gewusst:
          {{ cardProgress(card.id).remembered }} mal
        </p>
      </article>
    </div>

    <div v-else-if="activeView === 'study'">
      <h2>Übungsmodus</h2>

      <div v-if="studyFinished" class="panel">
        <h3>Übungsrunde abgeschlossen!</h3>
        <p>Du hast alle {{ filteredCards.length }} ausgewählten Karten durchgeübt.</p>
        <button type="button" @click="startStudy">Noch einmal üben</button>
      </div>

      <article v-else-if="currentStudyCard" class="study-card">
        <p class="meta">
          Karte {{ studyIndex + 1 }} von {{ filteredCards.length }} ·
          {{ currentStudyCard.subject }} · {{ currentStudyCard.difficultyLevel }}
        </p>
        <h3>{{ currentStudyCard.question }}</h3>

        <button v-if="!answerVisible" type="button" @click="answerVisible = true">
          Antwort anzeigen
        </button>

        <div v-else>
          <p class="answer">{{ currentStudyCard.answer }}</p>
          <p>Hattest du die Antwort gewusst?</p>
          <div class="button-row">
            <button type="button" @click="finishStudyCard(true)">Ja, gewusst</button>
            <button type="button" @click="finishStudyCard(false)">Noch üben</button>
          </div>
        </div>
      </article>
    </div>

    <div v-else-if="activeView === 'quiz'">
      <h2>Quiz</h2>

      <div v-if="quizFinished" class="panel">
        <h3>Quiz beendet</h3>
        <p>Du hast {{ quizScore }} von {{ quizCards.length }} Fragen richtig beantwortet.</p>
        <button type="button" @click="startQuiz">Neues Quiz starten</button>
      </div>

      <article v-else-if="currentQuizCard" class="study-card">
        <p class="meta">Frage {{ quizIndex + 1 }} von {{ quizCards.length }}</p>
        <h3>{{ currentQuizCard.question }}</h3>

        <div class="options">
          <button
            v-for="option in quizOptions"
            :key="option"
            type="button"
            :disabled="quizAnswered"
            :class="{
              correct: quizAnswered && option === currentQuizCard.answer,
              incorrect: quizAnswered && option === quizAnswer && option !== currentQuizCard.answer,
            }"
            @click="submitQuizAnswer(option)"
          >
            {{ option }}
          </button>
        </div>

        <div v-if="quizAnswered">
          <p v-if="quizAnswer === currentQuizCard.answer" class="success">Richtig!</p>
          <p v-else class="error">Die richtige Antwort ist: {{ currentQuizCard.answer }}</p>
          <button type="button" @click="nextQuizQuestion">
            {{ quizIndex + 1 === quizCards.length ? 'Ergebnis anzeigen' : 'Nächste Frage' }}
          </button>
        </div>
      </article>
    </div>

    <div v-else>
      <h2>Dein Lernfortschritt</h2>

      <div class="summary">
        <p>
          <strong>Geübte Karten:</strong> {{ progressSummary.practicedCards }} /
          {{ flashcards.length }}
        </p>
        <p><strong>Übungsversuche:</strong> {{ progressSummary.attempts }}</p>
        <p><strong>Richtig gewusst:</strong> {{ progressSummary.remembered }}</p>
        <p><strong>Richtige Antworten:</strong> {{ progressSummary.correctPercent }} %</p>
      </div>

      <p v-if="progressSummary.attempts === 0">
        Dein Fortschritt erscheint hier, sobald du Karten übst oder ein Quiz machst.
      </p>

      <article v-for="card in flashcards" :key="card.id" class="card">
        <p class="meta">{{ card.subject }} · {{ card.difficultyLevel }}</p>
        <h3>{{ card.question }}</h3>
        <p>Versuche: {{ cardProgress(card.id).attempts }}</p>
        <p>Gewusst: {{ cardProgress(card.id).remembered }} mal</p>
        <p>Noch zu üben: {{ cardProgress(card.id).reviewAgain }} mal</p>
      </article>
    </div>
  </section>
</template>

<style scoped>
.flashlearn {
  max-width: 900px;
  margin: 0 auto;
  padding: 24px;
}

.navigation,
.button-row,
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin: 16px 0;
}

.card-form {
  display: grid;
  gap: 12px;
  max-width: 500px;
  margin-bottom: 28px;
}

label {
  display: grid;
  gap: 6px;
}

input,
textarea,
select,
button {
  padding: 10px;
  font: inherit;
}

textarea {
  min-height: 80px;
}

button {
  cursor: pointer;
}

button:disabled {
  cursor: default;
  opacity: 0.7;
}

.navigation .active {
  border-color: #42b883;
  color: #42b883;
}

.card,
.study-card,
.panel,
.summary {
  margin: 12px 0;
  padding: 18px;
  border: 1px solid #42b883;
  border-radius: 10px;
}

.meta {
  opacity: 0.75;
}

.answer {
  padding: 12px;
  border-radius: 8px;
  background: #42b88320;
}

.options {
  display: grid;
  gap: 10px;
  margin: 16px 0;
}

.options button {
  text-align: left;
}

.options .correct {
  border-color: #16834f;
  background: #42b88330;
}

.options .incorrect,
.error {
  color: #c33;
}

.success {
  color: #16834f;
}

@media (max-width: 600px) {
  .flashlearn {
    padding: 16px;
  }

  .filters label {
    width: 100%;
  }
}
</style>
