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
type AuthMode = 'login' | 'register'

type AuthResponse = {
  token: string
  userId: number
  email: string
}

const API_URL = 'https://flashcardbackend-ddkh.onrender.com'
const PROGRESS_KEY = 'flashlearn-progress'
const AUTH_TOKEN_KEY = 'flashlearn-token'
const AUTH_USER_ID_KEY = 'flashlearn-user-id'
const AUTH_EMAIL_KEY = 'flashlearn-user-email'

function storedUserId(): number | null {
  const value = Number(localStorage.getItem(AUTH_USER_ID_KEY))
  return Number.isInteger(value) && value > 0 ? value : null
}

const authToken = ref(localStorage.getItem(AUTH_TOKEN_KEY) ?? '')
const userId = ref<number | null>(storedUserId())
const userEmail = ref(localStorage.getItem(AUTH_EMAIL_KEY) ?? '')
const authMode = ref<AuthMode>('login')
const authEmailInput = ref('')
const authPasswordInput = ref('')
const authSaving = ref(false)

const flashcards = ref<Flashcard[]>([])
const progress = ref<ProgressById>({})

const subject = ref('')
const question = ref('')
const answer = ref('')
const difficultyLevel = ref('Medium')
const editingId = ref<number | null>(null)

const subjectFilter = ref('Alle')
const difficultyFilter = ref('Alle')
const activeView = ref<View>('cards')

const loading = ref(false)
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

function progressKey(id: number) {
  return `${PROGRESS_KEY}-${id}`
}

function readProgress(id: number): ProgressById {
  try {
    const savedProgress =
      localStorage.getItem(progressKey(id)) ?? localStorage.getItem(PROGRESS_KEY)

    return savedProgress ? (JSON.parse(savedProgress) as ProgressById) : {}
  } catch {
    return {}
  }
}

watch(
  progress,
  (newProgress) => {
    if (userId.value === null) return

    try {
      localStorage.setItem(progressKey(userId.value), JSON.stringify(newProgress))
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

async function responseError(response: Response, fallback: string): Promise<string> {
  const body = await response.text()
  if (!body) return fallback

  try {
    const parsed = JSON.parse(body) as { detail?: string; message?: string }
    return parsed.detail ?? parsed.message ?? body
  } catch {
    return body
  }
}

function clearSession() {
  authToken.value = ''
  userId.value = null
  userEmail.value = ''
  flashcards.value = []
  progress.value = {}
  editingId.value = null
  activeView.value = 'cards'

  localStorage.removeItem(AUTH_TOKEN_KEY)
  localStorage.removeItem(AUTH_USER_ID_KEY)
  localStorage.removeItem(AUTH_EMAIL_KEY)
}

function expireSession() {
  clearSession()
  error.value = 'Deine Anmeldung ist abgelaufen. Bitte melde dich erneut an.'
}

function logout() {
  clearSession()
  error.value = ''
  success.value = ''
}

function toggleAuthMode() {
  authMode.value = authMode.value === 'login' ? 'register' : 'login'
  authPasswordInput.value = ''
  error.value = ''
  success.value = ''
}

async function authenticate() {
  authSaving.value = true
  error.value = ''
  success.value = ''

  try {
    const endpoint = authMode.value === 'register' ? 'register' : 'login'
    const response = await fetch(`${API_URL}/auth/${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: authEmailInput.value.trim(),
        password: authPasswordInput.value,
      }),
    })

    if (!response.ok) {
      throw new Error(await responseError(response, 'Anmeldung fehlgeschlagen.'))
    }

    const session = (await response.json()) as AuthResponse

    authToken.value = session.token
    userId.value = session.userId
    userEmail.value = session.email

    localStorage.setItem(AUTH_TOKEN_KEY, session.token)
    localStorage.setItem(AUTH_USER_ID_KEY, String(session.userId))
    localStorage.setItem(AUTH_EMAIL_KEY, session.email)

    progress.value = readProgress(session.userId)
    authPasswordInput.value = ''

    await loadFlashcards()
  } catch (caught) {
    error.value =
      caught instanceof Error ? caught.message : 'Anmeldung fehlgeschlagen.'
  } finally {
    authSaving.value = false
  }
}

async function loadFlashcards() {
  if (!authToken.value) return

  loading.value = true
  error.value = ''

  try {
    const response = await fetch(`${API_URL}/flashcards`, {
      headers: {
        Authorization: `Bearer ${authToken.value}`,
      },
    })

    if (response.status === 401) {
      expireSession()
      return
    }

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

function resetCardForm() {
  subject.value = ''
  question.value = ''
  answer.value = ''
  difficultyLevel.value = 'Medium'
  editingId.value = null
}

function editFlashcard(card: Flashcard) {
  subject.value = card.subject
  question.value = card.question
  answer.value = card.answer
  difficultyLevel.value = card.difficultyLevel
  editingId.value = card.id
  activeView.value = 'cards'
  error.value = ''
  success.value = ''
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

function cancelEdit() {
  resetCardForm()
  error.value = ''
  success.value = ''
}

async function saveFlashcard() {
  saving.value = true
  error.value = ''
  success.value = ''

  const isEditing = editingId.value !== null
  const url = isEditing
    ? `${API_URL}/flashcards/${editingId.value}`
    : `${API_URL}/flashcards`

  try {
    const response = await fetch(url, {
      method: isEditing ? 'PUT' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken.value}`,
      },
      body: JSON.stringify({
        subject: subject.value,
        question: question.value,
        answer: answer.value,
        difficultyLevel: difficultyLevel.value,
      }),
    })

    if (response.status === 401) {
      expireSession()
      return
    }

    if (!response.ok) {
      throw new Error(
        await responseError(
          response,
          isEditing ? 'Die Lernkarte konnte nicht geändert werden.' : 'Die Lernkarte konnte nicht gespeichert werden.',
        ),
      )
    }

    const savedFlashcard = (await response.json()) as Flashcard

    if (isEditing) {
      const index = flashcards.value.findIndex((card) => card.id === savedFlashcard.id)
      if (index !== -1) flashcards.value[index] = savedFlashcard
      success.value = 'Die Lernkarte wurde geändert.'
    } else {
      flashcards.value.unshift(savedFlashcard)
      success.value = 'Die Lernkarte wurde gespeichert.'
    }

    resetCardForm()
  } catch (caught) {
    error.value =
      caught instanceof Error ? caught.message : 'Speichern fehlgeschlagen.'
  } finally {
    saving.value = false
  }
}

async function deleteFlashcard(card: Flashcard) {
  const confirmed = window.confirm(
    `Möchtest du die Lernkarte „${card.question}“ wirklich löschen?`,
  )
  if (!confirmed) return

  error.value = ''
  success.value = ''

  try {
    const response = await fetch(`${API_URL}/flashcards/${card.id}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${authToken.value}`,
      },
    })

    if (response.status === 401) {
      expireSession()
      return
    }

    if (!response.ok) {
      throw new Error('Die Lernkarte konnte nicht gelöscht werden.')
    }

    flashcards.value = flashcards.value.filter((item) => item.id !== card.id)

    const updatedProgress = { ...progress.value }
    delete updatedProgress[card.id]
    progress.value = updatedProgress

    if (editingId.value === card.id) resetCardForm()

    success.value = 'Die Lernkarte wurde gelöscht.'
  } catch {
    error.value = 'Die Lernkarte konnte nicht gelöscht werden.'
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
  if (firstCard) quizOptions.value = makeQuizOptions(firstCard)
}

function submitQuizAnswer(selectedAnswer: string) {
  if (quizAnswered.value || !currentQuizCard.value) return

  quizAnswer.value = selectedAnswer
  quizAnswered.value = true

  const isCorrect = selectedAnswer === currentQuizCard.value.answer
  if (isCorrect) quizScore.value += 1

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
  if (nextCard) quizOptions.value = makeQuizOptions(nextCard)
}

onMounted(() => {
  if (authToken.value && userId.value !== null) {
    progress.value = readProgress(userId.value)
    void loadFlashcards()
  } else {
    clearSession()
  }
})
</script>

<template>
  <section class="flashlearn">
    <p class="intro">Erstelle Lernkarten, übe sie und beobachte deinen Lernfortschritt.</p>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="success" class="success" role="status">{{ success }}</p>

    <section v-if="!authToken" class="panel auth-panel">
      <h2>{{ authMode === 'login' ? 'Anmelden' : 'Konto erstellen' }}</h2>
      <p>
        {{ authMode === 'login'
        ? 'Melde dich an, um deine Lernkarten zu öffnen.'
        : 'Erstelle ein Konto, um eigene Lernkarten zu speichern.' }}
      </p>

      <form class="card-form auth-form" @submit.prevent="authenticate">
        <label>
          E-Mail
          <input
            v-model="authEmailInput"
            type="email"
            autocomplete="email"
            required
          />
        </label>

        <label>
          Passwort
          <input
            v-model="authPasswordInput"
            type="password"
            :autocomplete="authMode === 'register' ? 'new-password' : 'current-password'"
            minlength="8"
            required
          />
        </label>

        <button type="submit" :disabled="authSaving">
          {{
            authSaving
              ? 'Wird verarbeitet …'
              : authMode === 'login'
                ? 'Anmelden'
                : 'Konto erstellen'
          }}
        </button>
      </form>

      <button class="text-button" type="button" @click="toggleAuthMode">
        {{
          authMode === 'login'
            ? 'Noch kein Konto? Jetzt registrieren'
            : 'Schon ein Konto? Zur Anmeldung'
        }}
      </button>
    </section>

    <div v-else>
      <div class="account-bar">
        <span>Angemeldet als {{ userEmail }}</span>
        <button type="button" @click="logout">Abmelden</button>
      </div>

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
        <h2>{{ editingId === null ? 'Neue Lernkarte' : 'Lernkarte bearbeiten' }}</h2>

        <form class="card-form" @submit.prevent="saveFlashcard">
          <label>
            Fach
            <input v-model="subject" maxlength="255" required />
          </label>

          <label>
            Frage
            <input v-model="question" maxlength="255" required />
          </label>

          <label>
            Antwort
            <textarea v-model="answer" maxlength="255" required />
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
            {{
              saving
                ? 'Wird gespeichert …'
                : editingId === null
                  ? 'Lernkarte speichern'
                  : 'Änderungen speichern'
            }}
          </button>

          <button
            v-if="editingId !== null"
            class="cancel-button"
            type="button"
            @click="cancelEdit"
          >
            Abbrechen
          </button>
        </form>

        <h2>Deine Lernkarten</h2>
        <p v-if="!loading && filteredCards.length === 0">
          Für diese Auswahl gibt es keine Lernkarten.
        </p>

        <article v-for="card in filteredCards" :key="card.id" class="card">
          <p class="meta">{{ card.subject }} · {{ card.difficultyLevel }}</p>
          <h3>{{ card.question }}</h3>
          <p><strong>Antwort:</strong> {{ card.answer }}</p>
          <p>
            Geübt: {{ cardProgress(card.id).attempts }} mal ·
            Gewusst: {{ cardProgress(card.id).remembered }} mal
          </p>

          <div class="card-actions">
            <button
              class="icon-button"
              type="button"
              :aria-label="`Lernkarte bearbeiten: ${card.question}`"
              title="Bearbeiten"
              @click="editFlashcard(card)"
            >
              ✏️
            </button>
            <button
              class="icon-button delete-button"
              type="button"
              :aria-label="`Lernkarte löschen: ${card.question}`"
              title="Löschen"
              @click="deleteFlashcard(card)"
            >
              🗑️
            </button>
          </div>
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
                incorrect:
                  quizAnswered &&
                  option === quizAnswer &&
                  option !== currentQuizCard.answer,
              }"
              @click="submitQuizAnswer(option)"
            >
              {{ option }}
            </button>
          </div>

          <div v-if="quizAnswered">
            <p v-if="quizAnswer === currentQuizCard.answer" class="success">Richtig!</p>
            <p v-else class="error">
              Die richtige Antwort ist: {{ currentQuizCard.answer }}
            </p>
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
            <strong>Geübte Karten:</strong>
            {{ progressSummary.practicedCards }} / {{ flashcards.length }}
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
    </div>
  </section>
</template>

<style scoped>
.flashlearn {
  max-width: 920px;
  margin: 0 auto;
  padding-bottom: 48px;
}

.intro {
  max-width: 680px;
  margin-bottom: 28px;
  color: #b6c8bd;
  font-size: 1.08rem;
}

h2 {
  margin: 30px 0 16px;
  font-size: 1.45rem;
}

.navigation,
.account-bar,
.button-row,
.card-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.navigation {
  margin: 20px 0;
  padding: 8px;
  border: 1px solid #263d32;
  border-radius: 16px;
  background: #111d18;
}

.account-bar {
  justify-content: space-between;
  margin: 16px 0;
  color: #c8d8ce;
}

button {
  padding: 10px 16px;
  border: 1px solid #355545;
  border-radius: 10px;
  color: #e8f4ec;
  background: #1b3025;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 150ms ease,
    border-color 150ms ease,
    transform 150ms ease;
}

button:hover:not(:disabled) {
  border-color: #42b883;
  background: #254735;
  transform: translateY(-1px);
}

button:focus-visible,
input:focus-visible,
textarea:focus-visible,
select:focus-visible {
  outline: 3px solid #42b883;
  outline-offset: 2px;
}

button:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.navigation .active {
  border-color: #42b883;
  color: #092016;
  background: #42b883;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  margin: 20px 0 28px;
  padding: 18px;
  border: 1px solid #263d32;
  border-radius: 14px;
  background: #111d18;
}

label {
  display: grid;
  flex: 1;
  gap: 7px;
  min-width: 180px;
  color: #c8d8ce;
  font-size: 0.94rem;
  font-weight: 600;
}

.card-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 32px;
  padding: 22px;
  border: 1px solid #2b4438;
  border-radius: 18px;
  background: linear-gradient(145deg, #16251d, #101a15);
}

.card-form label:nth-child(3),
.card-form > button {
  grid-column: 1 / -1;
}

input,
textarea,
select {
  width: 100%;
  padding: 11px 12px;
  border: 1px solid #355545;
  border-radius: 10px;
  color: #f2f7f3;
  background: #0e1913;
  font: inherit;
}

textarea {
  min-height: 100px;
  resize: vertical;
}

.card-form > button:not(.cancel-button) {
  justify-self: start;
  border-color: #42b883;
  color: #092016;
  background: #42b883;
}

.card-form > button:not(.cancel-button):hover:not(:disabled) {
  background: #62d19e;
}

.cancel-button {
  justify-self: start;
}

.auth-panel {
  max-width: 560px;
  margin: 24px auto;
}

.auth-panel > p {
  color: #c5d2ca;
}

.text-button {
  border: 0;
  padding-left: 0;
  color: #93d8b2;
  background: transparent;
}

.text-button:hover:not(:disabled) {
  border: 0;
  color: #c3f1d5;
  background: transparent;
  transform: none;
}

.card,
.study-card,
.panel,
.summary {
  margin: 14px 0;
  padding: 22px;
  border: 1px solid #2b4438;
  border-radius: 16px;
  background: linear-gradient(145deg, #16251d, #111b16);
  box-shadow: 0 10px 28px rgb(0 0 0 / 14%);
}

.card {
  transition:
    border-color 150ms ease,
    transform 150ms ease;
}

.card:hover {
  border-color: #42b883;
  transform: translateY(-2px);
}

.card h3,
.study-card h3,
.panel h3 {
  margin: 10px 0 14px;
  color: #f2f7f3;
  font-size: 1.2rem;
  font-weight: 700;
}

.card p,
.study-card p,
.panel p {
  margin: 8px 0;
  color: #c5d2ca;
}

.meta {
  display: inline-block;
  padding: 4px 9px;
  border: 1px solid #355545;
  border-radius: 999px;
  color: #93d8b2 !important;
  background: #10251a;
  font-size: 0.82rem;
  font-weight: 600;
}

strong {
  color: #eff8f2;
  font-weight: 700;
}

.card-actions {
  justify-content: flex-end;
  margin-top: 16px;
}

.icon-button {
  min-width: 44px;
  padding: 8px 12px;
  font-size: 1.1rem;
}

.delete-button:hover:not(:disabled) {
  border-color: #d77979;
  background: #482626;
}

.study-card {
  padding: 28px;
}

.study-card h3 {
  margin: 18px 0;
  font-size: clamp(1.35rem, 3vw, 1.8rem);
}

.answer {
  margin: 18px 0;
  padding: 16px;
  border-left: 3px solid #42b883;
  border-radius: 8px;
  color: #e5f3e9 !important;
  background: #10251a;
}

.button-row,
.options {
  margin-top: 16px;
}

.options {
  display: grid;
}

.options button {
  text-align: left;
}

.options .correct {
  border-color: #42b883;
  background: #1c5036;
}

.options .incorrect {
  border-color: #d77979;
  background: #482626;
}

.summary {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.summary p {
  margin: 0;
  padding: 14px;
  border: 1px solid #263d32;
  border-radius: 12px;
  color: #c8d8ce;
  background: #111d18;
}

.error,
.success {
  margin: 14px 0;
  padding: 12px 14px;
  border-radius: 10px;
}

.error {
  border: 1px solid #794545;
  color: #ffc0c0;
  background: #321c1c;
}

.success {
  border: 1px solid #2e694b;
  color: #a7efc3;
  background: #142a1d;
}

@media (max-width: 600px) {
  .card-form,
  .summary {
    grid-template-columns: 1fr;
  }

  .card-form label:nth-child(3),
  .card-form > button {
    grid-column: auto;
  }

  .card-form,
  .card,
  .study-card,
  .panel,
  .summary {
    padding: 16px;
  }

  .filters label {
    min-width: 100%;
  }

  .navigation button {
    flex: 1;
  }
}
</style>
