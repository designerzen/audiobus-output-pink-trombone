// Registers the <pink-trombone> element and its audio worklet
import "./pink-trombone.js"

/** Event dispatched once the voice is ready; the same name audiobus listens for. */
export const EVENT_CONNECTED = "connected"

const midiNoteToFrequency = (noteNumber: number): number => 440 * 2 ** ((noteNumber - 69) / 12)

export interface Config {
	enabled: number // 1 for on, 0 for off
	frequency: number // Base frequency for the voice
	loudness: number // 0-1, volume of the synthesis
	tenseness: number // 0-1, controls voiced/voiceless balance
	audioContext?: AudioContext // Required: must be passed from app
	destination?: AudioNode // Where the voice is heard; defaults to audioContext.destination
}

/**
 * The tongue (index along the tract, diameter) of each vowel a lyric sings, in IPA: where Pink
 * Trombone's own tract chart marks them (diameter = 2 + 1.5 × its radius), and the rest between.
 */
export const VOWEL_TONGUE: Readonly<Record<string, { index: number; diameter: number }>> = {
	i: { index: 27.4, diameter: 2.32 },
	ɪ: { index: 27, diameter: 2.98 },
	e: { index: 23.5, diameter: 2.9 },
	ɛ: { index: 20, diameter: 3.5 },
	æ: { index: 15, diameter: 2.9 },
	a: { index: 13, diameter: 2.4 },
	ɑ: { index: 12.5, diameter: 2.2 },
	ɔ: { index: 12, diameter: 2.05 },
	o: { index: 17.7, diameter: 2.08 },
	ʊ: { index: 21.5, diameter: 2.4 },
	u: { index: 23, diameter: 2.15 },
	ʌ: { index: 18.1, diameter: 2.56 },
	ə: { index: 21, diameter: 2.9 },
	ɜ: { index: 21, diameter: 2.9 }
}
/** How quickly the tongue moves to a new vowel, in seconds (the time constant of its glide). */
const VOWEL_GLIDE = 0.02

const DEFAULT_OPTIONS: Config = {
	enabled: 1,
	frequency: 100,
	loudness: 1,
	tenseness: 0.6
}

/**
 * OutputPinkTrombone
 *
 * Integrates Pink Trombone (vocal synthesis engine) for speech-like sound generation.
 * Maps MIDI notes to vocal tract frequencies and controls synthesis parameters.
 */
export default class OutputPinkTrombone extends EventTarget {
	static ID: number = 0

	#uuid: string = "Output-Pink-Trombone-" + OutputPinkTrombone.ID++
	#config: Config
	#pinkTromboneElement: HTMLElement | null = null
	#audioContext: AudioContext | null = null
	#activeNotes: Map<number, number> = new Map() // noteNumber -> frequency mapping
	#isInitialized: boolean = false
	/** A lyric's vowels (IPA), one a note, while it is sung. */
	#vowels?: string[]
	#vowelAt = 0
	#output?: GainNode
	get output() {
		return this.#output
	}

	get uuid(): string {
		return this.#uuid
	}

	get name(): string {
		return "Pink Trombone"
	}

	get description(): string {
		return "Vocal synthesis using Pink Trombone"
	}

	get isConnected(): boolean {
		return this.#isInitialized
	}

	get isHidden(): boolean {
		return false
	}

	constructor(config: Partial<Config> = DEFAULT_OPTIONS) {
		super()
		this.#config = { ...DEFAULT_OPTIONS, ...config }
		this.initialise()
	}

	/**
	 * Initialize Pink Trombone element
	 * AudioContext must be provided via config.audioContext
	 */
	private initialise(): void {
		if (typeof window === "undefined") {
			return
		}

		try {
			// AudioContext must be provided from app
			if (!this.#config.audioContext) {
				console.error("[PINK-TROMBONE] AudioContext must be passed via config.audioContext")
				return
			}

			this.#audioContext = this.#config.audioContext

			this.#output = this.#audioContext.createGain()
			this.#output.connect(this.#config.destination ?? this.#audioContext.destination)
			this.#pinkTromboneElement = document.createElement("pink-trombone")
			document.body.appendChild(this.#pinkTromboneElement)
			// The element dispatches load in its constructor, before listeners can
			// be attached. Initialize it directly using the shared context.
			this.onPinkTromboneLoaded()
		} catch (error) {
			console.debug("[PINK-TROMBONE] Initialization failed:", error)
		}
	}

	/**
	 * Update synthesis parameters
	 */
	private updateSynthesisParameters(): void {
		if (!this.#pinkTromboneElement || !this.#isInitialized) {
			return
		}

		try {
			const element = this.#pinkTromboneElement as any

			if (element.loudness) {
				element.loudness.value = this.#config.loudness
			}

			if (element.tenseness) {
				element.tenseness.value = this.#config.tenseness
			}

			if (element.frequency) {
				element.frequency.value = this.#config.frequency
			}
		} catch (error) {
			console.debug("[PINK-TROMBONE] Failed to update parameters:", error)
		}
	}

	/**
	 * Start Pink Trombone voice synthesis
	 */
	private startSynthesis(): void {
		if (!this.#pinkTromboneElement || !this.#config.enabled || !this.#isInitialized) {
			return
		}

		try {
			const element = this.#pinkTromboneElement as any
			if (element.start && typeof element.start === "function") {
				element.start()
			}
		} catch (error) {
			console.debug("[PINK-TROMBONE] Failed to start synthesis:", error)
		}
	}

	/**
	 * Stop Pink Trombone voice synthesis
	 */
	private stopSynthesis(): void {
		if (!this.#pinkTromboneElement || !this.#isInitialized) {
			return
		}

		try {
			const element = this.#pinkTromboneElement as any
			if (element.stop && typeof element.stop === "function") {
				element.stop()
			}
		} catch (error) {
			console.debug("[PINK-TROMBONE] Failed to stop synthesis:", error)
		}
	}

	/**
	 * Set vocal tract constriction based on note
	 * Maps different notes to different vocal tract configurations for varied phonemes
	 */
	private setVocalConstriction(noteNumber: number): void {
		if (!this.#pinkTromboneElement || !this.#isInitialized) {
			return
		}

		try {
			const element = this.#pinkTromboneElement as any

			// Map notes to different constriction positions
			// Creates variation in the vocal tract shape
			const normalizedNote = noteNumber % 12 // Get pitch class (0-11)
			const index = 20 + (normalizedNote / 12) * 20 // Range: 20-40
			const diameter = 1 + Math.sin((normalizedNote / 12) * Math.PI) * 2 // Vary diameter 0.3-3

			// Use the tongue constriction API from Pink Trombone
			// Add a new constriction or set existing one
			if (element.addConstriction && typeof element.addConstriction === "function") {
				const constriction = element.addConstriction(index, diameter)
				if (!this.#activeNotes.has(noteNumber)) {
					this.#activeNotes.set(noteNumber, constriction)
				}
			}
		} catch (error) {
			console.debug("[PINK-TROMBONE] Failed to set vocal constriction:", error)
		}
	}

	/**
	 * Sing these vowels (IPA, such as a lyric input's syllables have), one a note, by moving the
	 * tongue; past the last, it holds. Undefined goes back to each note's own colour. Nothing is
	 * saved.
	 */
	singVowels(vowels: readonly string[] | undefined): void {
		this.#vowels = vowels?.length ? [...vowels] : undefined
		this.#vowelAt = 0
	}

	#shapeVowel(ipa: string): void {
		const shape = VOWEL_TONGUE[ipa] ?? VOWEL_TONGUE["ə"]
		const tongue = (this.#pinkTromboneElement as any)?.tongue as
			| { index?: AudioParam; diameter?: AudioParam }
			| undefined
		const at = this.#audioContext?.currentTime ?? 0
		for (const [param, value] of [
			[tongue?.index, shape.index],
			[tongue?.diameter, shape.diameter]
		] as const) {
			if (!param) {
				continue
			}
			if (typeof param.setTargetAtTime === "function") {
				param.cancelScheduledValues?.(at)
				param.setTargetAtTime(value, at, VOWEL_GLIDE)
			} else {
				param.value = value
			}
		}
	}

	/**
	 * Activate synthesis for a note
	 * Sets frequency and vocal tract configuration
	 */
	noteOn(noteNumber: number, velocity: number): void {
		if (!this.#config.enabled || !this.#isInitialized) {
			return
		}

		try {
			const frequency = midiNoteToFrequency(noteNumber)

			// Track active notes
			this.#activeNotes.set(noteNumber, frequency)

			// Start synthesis on first note
			if (this.#activeNotes.size === 1) {
				this.startSynthesis()
			}

			// Set frequency
			const element = this.#pinkTromboneElement as any
			if (element.frequency) {
				element.frequency.value = frequency
			}

			// Adjust loudness based on velocity
			if (element.loudness) {
				element.loudness.value = (velocity / 127) * this.#config.loudness
			}

			// Update vocal tract for this note
			if (this.#vowels) {
				this.#shapeVowel(this.#vowels[Math.min(this.#vowelAt++, this.#vowels.length - 1)])
			} else {
				this.setVocalConstriction(noteNumber)
			}

			console.debug("[PINK-TROMBONE] Note on:", { noteNumber, frequency, velocity })
		} catch (error) {
			console.debug("[PINK-TROMBONE] Note on failed:", error)
		}
	}

	/**
	 * Deactivate synthesis for a note
	 */
	noteOff(noteNumber: number): void {
		try {
			const constriction = this.#activeNotes.get(noteNumber)
			this.#activeNotes.delete(noteNumber)

			// Remove constriction if it exists
			if (constriction && this.#pinkTromboneElement) {
				const element = this.#pinkTromboneElement as any
				if (
					element.removeConstriction &&
					typeof element.removeConstriction === "function"
				) {
					element.removeConstriction(constriction)
				}
			}

			// Stop synthesis when all notes are released
			if (this.#activeNotes.size === 0) {
				this.stopSynthesis()
			} else if (this.#activeNotes.size > 0) {
				// If there are still active notes, use the highest frequency
				let highestFrequency = 0
				for (const freq of this.#activeNotes.values()) {
					if (typeof freq === "number" && freq > highestFrequency) {
						highestFrequency = freq
					}
				}

				const element = this.#pinkTromboneElement as any
				if (element.frequency && highestFrequency > 0) {
					element.frequency.value = highestFrequency
				}
			}

			console.debug("[PINK-TROMBONE] Note off:", { noteNumber })
		} catch (error) {
			console.debug("[PINK-TROMBONE] Note off failed:", error)
		}
	}

	/**
	 * Stop all active notes
	 */
	allNotesOff(): void {
		try {
			this.#activeNotes.clear()
			this.stopSynthesis()
		} catch (error) {
			console.debug("[PINK-TROMBONE] All notes off failed:", error)
		}
	}

	/**
	 * Connect to audio context (optional)
	 */
	async connect(): Promise<void> {
		return new Promise((resolve) => {
			if (this.#isInitialized) {
				resolve()
			} else {
				this.addEventListener(EVENT_CONNECTED, () => resolve(), { once: true })
			}
		})
	}

	/**
	 * Disconnect from audio context (optional)
	 */
	async disconnect(): Promise<void> {
		this.allNotesOff()
		this.#activeNotes.clear()
	}

	async destroy(): Promise<void> {
		await this.disconnect()
		;(this.#pinkTromboneElement as any)?.disconnect()
		this.#pinkTromboneElement?.remove()
		this.#output?.disconnect()
		this.#isInitialized = false
	}

	/**
	 * Create GUI controls for Pink Trombone parameters
	 */
	async createGui(): Promise<HTMLElement> {
		const container = document.createElement("div")
		container.classList.add("pink-trombone-gui")

		// Title
		const title = document.createElement("h3")
		title.innerText = "Pink Trombone"
		container.appendChild(title)

		// Loudness control
		const loudnessLabel = document.createElement("label")
		loudnessLabel.innerText = "Loudness:"
		container.appendChild(loudnessLabel)

		const loudnessSlider = document.createElement("input")
		loudnessSlider.type = "range"
		loudnessSlider.id = "pink-trombone-loudness"
		loudnessSlider.min = "0"
		loudnessSlider.max = "1"
		loudnessSlider.step = "0.01"
		loudnessSlider.value = this.#config.loudness.toString()
		loudnessSlider.addEventListener("input", (e) => {
			const target = e.target as HTMLInputElement
			this.#config.loudness = parseFloat(target.value)
			this.updateSynthesisParameters()
		})
		container.appendChild(loudnessSlider)

		// Tenseness control
		const tensenessLabel = document.createElement("label")
		tensenessLabel.innerText = "Tenseness:"
		container.appendChild(tensenessLabel)

		const tensenessSlider = document.createElement("input")
		tensenessSlider.type = "range"
		tensenessSlider.id = "pink-trombone-tenseness"
		tensenessSlider.min = "0"
		tensenessSlider.max = "1"
		tensenessSlider.step = "0.01"
		tensenessSlider.value = this.#config.tenseness.toString()
		tensenessSlider.addEventListener("input", (e) => {
			const target = e.target as HTMLInputElement
			this.#config.tenseness = parseFloat(target.value)
			this.updateSynthesisParameters()
		})
		container.appendChild(tensenessSlider)

		// Frequency control
		const frequencyLabel = document.createElement("label")
		frequencyLabel.innerText = "Frequency:"
		container.appendChild(frequencyLabel)

		const frequencySlider = document.createElement("input")
		frequencySlider.type = "range"
		frequencySlider.id = "pink-trombone-frequency"
		frequencySlider.min = "50"
		frequencySlider.max = "400"
		frequencySlider.step = "1"
		frequencySlider.value = this.#config.frequency.toString()
		frequencySlider.addEventListener("input", (e) => {
			const target = e.target as HTMLInputElement
			this.#config.frequency = parseFloat(target.value)
			this.updateSynthesisParameters()
		})
		container.appendChild(frequencySlider)

		// Pink Trombone element visualization
		const pinkTromboneContainer = document.createElement("div")
		pinkTromboneContainer.id = "pink-trombone-element-container"
		if (this.#pinkTromboneElement) {
			// Show UI if available
			const element = this.#pinkTromboneElement as any
			if (element.startUI && typeof element.startUI === "function") {
				element.startUI()
			}
		}
		container.appendChild(pinkTromboneContainer)

		return container
	}

	/**
	 * Destroy GUI controls for Pink Trombone
	 */
	async destroyGui(): Promise<void> {
		// Store event handler references for removal
		const handlers = new Map<string, EventListener>()

		const loudnessSlider = document.getElementById("pink-trombone-loudness") as HTMLInputElement
		const tensenessSlider = document.getElementById(
			"pink-trombone-tenseness"
		) as HTMLInputElement
		const frequencySlider = document.getElementById(
			"pink-trombone-frequency"
		) as HTMLInputElement

		if (loudnessSlider) {
			loudnessSlider.removeEventListener("input", handlers.get("loudness") || (() => {}))
		}
		if (tensenessSlider) {
			tensenessSlider.removeEventListener("input", handlers.get("tenseness") || (() => {}))
		}
		if (frequencySlider) {
			frequencySlider.removeEventListener("input", handlers.get("frequency") || (() => {}))
		}

		// Stop UI visualization
		if (this.#pinkTromboneElement) {
			const element = this.#pinkTromboneElement as any
			if (element.stopUI && typeof element.stopUI === "function") {
				element.stopUI()
			}
		}
	}

	/**
	 * Handle Pink Trombone loaded event
	 */
	private onPinkTromboneLoaded(): void {
		if (!this.#pinkTromboneElement || !this.#audioContext) {
			return
		}

		try {
			const element = this.#pinkTromboneElement as any

			// Set the audio context
			Promise.resolve(element.setAudioContext(this.#audioContext))
				.then(() => {
					// Connect to audio destination
					element.connect(this.#output)

					// Set initial parameters
					this.#isInitialized = true
					this.updateSynthesisParameters()
					this.dispatchEvent(new CustomEvent(EVENT_CONNECTED))

					console.debug("[PINK-TROMBONE] Initialized successfully")
				})
				.catch((error: Error) => {
					console.debug("[PINK-TROMBONE] Failed to setup audio:", error)
				})
		} catch (error) {
			console.debug("[PINK-TROMBONE] Error in onPinkTromboneLoaded:", error)
		}
	}
}

// Add type declaration for pink-trombone element
declare global {
	namespace JSX {
		interface IntrinsicElements {
			"pink-trombone": any
		}
	}
}