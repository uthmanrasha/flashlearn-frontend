import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import FlashcardList from '../FlashcardList.vue'

type Flashcard = {
  id: number
  subject: string
  question: string
  answer: string
  difficultyLevel: string
}

const apiUrl = 'https://flashcardbackend-ddkh.onrender.com'
const progressKey = 'flashlearn-progress'

const cards: Flashcard[] = [
  {
    id: 1,
    subject: 'Informatik',
    question: 'Was ist Polymorphie?',
    answer: 'Ein Konzept der objektorientierten Programmierung.',
    difficultyLevel: 'Hard',
  },
  {
    id: 2,
    subject: 'Biologie',
    question: 'Was machen Mitochondrien?',
    answer: 'Sie sind die Kraftwerke der Zelle.',
    difficultyLevel: 'Medium',
  },
]

const fetchMock = vi.fn()
const memoryStorage = new Map<string, string>()

const localStorageMock = {
  getItem: (key: string) => memoryStorage.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memoryStorage.set(key, String(value))
  },
  removeItem: (key: string) => {
    memoryStorage.delete(key)
  },
  clear: () => memoryStorage.clear(),
}

vi.stubGlobal('localStorage', localStorageMock as Storage)
vi.stubGlobal('fetch', fetchMock)

function jsonResponse(data: unknown) {
  return {
    ok: true,
    json: async () => data,
  }
}

async function mountWithCards(flashcards = cards) {
  fetchMock.mockResolvedValueOnce(jsonResponse(flashcards))

  const wrapper = mount(FlashcardList)
  await flushPromises()

  return wrapper
}

beforeEach(() => {
  memoryStorage.clear()
  fetchMock.mockReset()
})

describe('FlashcardList', () => {
  it('lädt und zeigt die Lernkarten an', async () => {
    const wrapper = await mountWithCards()

    expect(wrapper.text()).toContain('Was ist Polymorphie?')
    expect(wrapper.text()).toContain('Was machen Mitochondrien?')
    expect(wrapper.text()).toContain('Ein Konzept der objektorientierten Programmierung.')
  })

  it('sendet eine neue Lernkarte an das Backend', async () => {
    const savedCard: Flashcard = {
      id: 3,
      subject: 'Mathematik',
      question: 'Was ist 2 + 2?',
      answer: '4',
      difficultyLevel: 'Einfach',
    }

    fetchMock
      .mockResolvedValueOnce(jsonResponse(cards))
      .mockResolvedValueOnce(jsonResponse(savedCard))

    const wrapper = mount(FlashcardList)
    await flushPromises()

    const inputs = wrapper.findAll('.card-form input')
    await inputs[0]!.setValue('Mathematik')
    await inputs[1]!.setValue('Was ist 2 + 2?')
    await wrapper.find('.card-form textarea').setValue('4')
    await wrapper.find('.card-form select').setValue('Einfach')
    await wrapper.find('.card-form').trigger('submit')
    await flushPromises()

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      `${apiUrl}/flashcards`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          subject: 'Mathematik',
          question: 'Was ist 2 + 2?',
          answer: '4',
          difficultyLevel: 'Einfach',
        }),
      }),
    )

    expect(wrapper.text()).toContain('Die Lernkarte wurde gespeichert.')
    expect(wrapper.text()).toContain('Was ist 2 + 2?')
  })

  it('filtert Lernkarten nach Schwierigkeitsgrad', async () => {
    const wrapper = await mountWithCards()

    await wrapper.findAll('.filters select')[1]!.setValue('Hard')

    expect(wrapper.text()).toContain('Was ist Polymorphie?')
    expect(wrapper.text()).not.toContain('Was machen Mitochondrien?')
  })

  it('übt eine Karte und speichert den Fortschritt im Browser', async () => {
    const wrapper = await mountWithCards()

    const studyButton = wrapper
      .findAll('nav button')
      .find((button) => button.text().trim() === 'Üben')
    expect(studyButton).toBeDefined()
    await studyButton!.trigger('click')

    const shownQuestion = wrapper.find('.study-card h3').text()
    const card = cards.find((item) => item.question === shownQuestion)
    expect(card).toBeDefined()

    await wrapper
      .findAll('button')
      .find((button) => button.text().trim() === 'Antwort anzeigen')!
      .trigger('click')

    await wrapper
      .findAll('button')
      .find((button) => button.text().trim() === 'Ja, gewusst')!
      .trigger('click')

    await flushPromises()

    const savedProgress = JSON.parse(localStorage.getItem(progressKey) ?? '{}') as Record<
      number,
      { attempts: number; remembered: number }
    >

    expect(savedProgress[card!.id]?.attempts).toBe(1)
    expect(savedProgress[card!.id]?.remembered).toBe(1)
  })

  it('startet ein Quiz und speichert eine richtige Antwort', async () => {
    const wrapper = await mountWithCards()

    const quizButton = wrapper
      .findAll('nav button')
      .find((button) => button.text().trim() === 'Quiz starten')
    expect(quizButton).toBeDefined()
    await quizButton!.trigger('click')

    const shownQuestion = wrapper.find('.study-card h3').text()
    const card = cards.find((item) => item.question === shownQuestion)
    expect(card).toBeDefined()

    const correctAnswerButton = wrapper
      .findAll('.options button')
      .find((button) => button.text().trim() === card!.answer)
    expect(correctAnswerButton).toBeDefined()
    await correctAnswerButton!.trigger('click')
    await flushPromises()

    expect(wrapper.find('.study-card').text()).toContain('Richtig!')

    const savedProgress = JSON.parse(localStorage.getItem(progressKey) ?? '{}') as Record<
      number,
      { attempts: number; remembered: number }
    >

    expect(savedProgress[card!.id]?.attempts).toBe(1)
    expect(savedProgress[card!.id]?.remembered).toBe(1)
  })
})
