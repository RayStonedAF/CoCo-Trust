<script>
  import { onMount, getContext } from 'svelte';
  import Header from '../components/Header.svelte';
  import BottomNav from '../components/BottomNav.svelte';
  import ChatBubble from '../components/ChatBubble.svelte';
  import ErrorBanner from '../components/ErrorBanner.svelte';
  import { api } from '../lib/api.js';
  import { userStore } from '../stores/userStore.js';
  import micIcon from '../assets/mic.svg';

  const goto = getContext('goto');
  let messages = [];
  let inputValue = '';
  let loading = false;
  let error = '';
  let userName = 'friend';
  let textToSpeech = false;
  let listeningForVoice = false;
  let isListening = false;
  
  // MediaRecorder for audio capture
  let mediaStream = null;
  let mediaRecorder = null;
  let audioChunks = [];
  let isRecording = false;

  userStore.subscribe(user => {
    userName = user.name;
    textToSpeech = user.settings.textToSpeech;
  });

  // MediaRecorder for audio capture
  async function startVoiceInput() {
    console.log('[Audio] Starting voice input...');
    isListening = true;
    listeningForVoice = true;
    audioChunks = [];
    error = '';

    try {
      // Request microphone access
      mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      console.log('[Audio] Microphone access granted');

      // Create MediaRecorder
      mediaRecorder = new MediaRecorder(mediaStream);
      
      mediaRecorder.ondataavailable = (event) => {
        audioChunks.push(event.data);
      };

      mediaRecorder.onstop = async () => {
        console.log('[Audio] Recording stopped, creating audio blob');
        const audioBlob = new Blob(audioChunks, { type: 'audio/wav' });
        await transcribeAudio(audioBlob);
      };

      mediaRecorder.start();
      console.log('[Audio] Recording started');
    } catch (err) {
      console.error('[Audio] Error accessing microphone:', err);
      error = 'Mikrofon-Zugriff verweigert';
      isListening = false;
      listeningForVoice = false;
    }
  }

  function stopVoiceInput() {
    if (!mediaRecorder || mediaRecorder.state === 'inactive') return;

    console.log('[Audio] Stopping voice input...');
    mediaRecorder.stop();

    // Stop all microphone tracks
    if (mediaStream) {
      mediaStream.getTracks().forEach(track => {
        track.stop();
      });
    }
  }

  async function transcribeAudio(audioBlob) {
    console.log('[STT] Transcribing audio blob, size:', audioBlob.size);
    
    try {
      // Read blob as ArrayBuffer
      const arrayBuffer = await audioBlob.arrayBuffer();
      console.log('[STT] ArrayBuffer size:', arrayBuffer.byteLength);

      const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001';
      const response = await fetch(`${BASE_URL}/api/ai/transcribe`, {
        method: 'POST',
        headers: {
          'Content-Type': 'audio/wav'
        },
        body: arrayBuffer
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('[STT] Error response:', errorText);
        throw new Error(`HTTP ${response.status}: ${errorText}`);
      }

      const data = await response.json();
      const transcript = data.text;
      
      console.log('[STT] Transcript received:', transcript);

      if (transcript && transcript.trim()) {
        inputValue = transcript;
        console.log('[STT] Set inputValue to:', transcript);
        // Auto-send after a brief delay
        setTimeout(() => {
          sendMessage();
        }, 200);
      } else {
        error = 'Keine Sprache erkannt. Versuche es nochmal!';
        isListening = false;
        listeningForVoice = false;
      }
    } catch (err) {
      console.error('[STT] Transcription error:', err.message);
      error = `Fehler: ${err.message}`;
      isListening = false;
      listeningForVoice = false;
    }
  }

  onMount(() => {
    // Initial message from CoCo
    messages = [
      {
        role: 'assistant',
        content: `Hey ${userName}, what do you want to cook today?`,
        isUser: false
      }
    ];
  });

  async function sendMessage() {
    if (!inputValue.trim()) return;

    // Add user message
    const userMsg = inputValue;
    messages = [...messages, { role: 'user', content: userMsg, isUser: true }];
    inputValue = '';

    try {
      loading = true;

      // Build messages array with system context (like reference code)
      const messagesToSend = [
        {
          role: 'system',
          content: `You are CoCo, a friendly and encouraging cooking companion AI. You help ${userName} find recipes, answer cooking questions, and provide encouragement. Keep responses concise and friendly. End with a cooking tip or encouragement when appropriate.`
        },
        ...messages.map(m => ({ role: m.role, content: m.content }))
      ];

      // Call backend
      const response = await api.chatWithCoco(messagesToSend, userName);

      // Add assistant response
      const assistantMsg = response.reply || 'I\'m not sure how to respond to that.';
      messages = [
        ...messages,
        { role: 'assistant', content: assistantMsg, isUser: false }
      ];

      // Use Deepgram TTS if enabled
      if (textToSpeech) {
        await playDeepgramTTS(assistantMsg);
      }

      loading = false;
    } catch (err) {
      console.error('Chat error:', err);
      error = err.message;
      loading = false;
    }
  }

  async function playDeepgramTTS(text) {
    try {
      console.log('[TTS] Requesting Deepgram TTS...');
      const BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001';
      
      const response = await fetch(`${BASE_URL}/api/ai/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
      });

      if (!response.ok) {
        console.error('[TTS] Response error:', response.status);
        throw new Error(`HTTP ${response.status}`);
      }

      const audioBlob = await response.blob();
      const audioUrl = URL.createObjectURL(audioBlob);
      const audio = new Audio(audioUrl);
      
      console.log('[TTS] Playing audio...');
      await audio.play();
    } catch (err) {
      console.error('[TTS] Error:', err);
      error = `TTS Error: ${err.message}`;
    }
  }

  function handleKeydown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  function toggleVoiceInput() {
    if (isListening) {
      stopVoiceInput();
    } else {
      startVoiceInput();
    }
  }

  function handleCloseError() {
    error = '';
  }
</script>

<Header />

<div class="page-container chat-page">
  <h1>CoCo says hello!</h1>

  <div class="chat-container">
    <div class="greeting-box">
      <p>Hey {userName}, what do you want to cook today?</p>
    </div>

    {#if error}
      <ErrorBanner message={error} onClose={handleCloseError} />
    {/if}

    <div class="messages">
      {#each messages as msg}
        <ChatBubble message={msg.content} isUser={msg.isUser} />
      {/each}
    </div>

    <div class="input-area">
      {#if listeningForVoice}
        <div class="listening-indicator">
          🎤 Listening...
        </div>
      {/if}
      <div class="input-row">
        <textarea
          bind:value={inputValue}
          on:keydown={handleKeydown}
          placeholder="Type here"
          class="chat-input"
          disabled={loading}
        />
        <button
          on:click={toggleVoiceInput}
          class="voice-btn"
          class:listening={isListening}
          title={isListening ? "Click to stop listening" : "Click to speak"}
          disabled={loading}
        >
          <img src={micIcon} alt="microphone" class="mic-icon" />
        </button>
      </div>
      <button
        on:click={sendMessage}
        class="send-btn"
        disabled={loading || !inputValue.trim()}
      >
        {loading ? '...' : 'Send'}
      </button>
    </div>
  </div>
</div>

<BottomNav />

<style>
  .chat-page {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  .chat-page h1 {
    margin: 0 0 1rem 0;
  }

  .chat-container {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    flex: 1;
  }

  .greeting-box {
    background: #1a1410;
    border: 1px solid #6b4d3d;
    border-radius: 1rem;
    padding: 1.5rem;
    text-align: center;
  }

  .greeting-box p {
    margin: 0;
    color: #a89878;
    font-style: italic;
  }

  .messages {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    flex: 1;
    overflow-y: auto;
    max-height: 400px;
  }

  .input-area {
    margin-top: 1rem;
    padding-top: 1rem;
    border-top: 1px solid #6b4d3d;
  }

  .listening-indicator {
    text-align: center;
    color: #d4a574;
    font-weight: 500;
    margin-bottom: 0.5rem;
    animation: pulse 1.5s ease-in-out infinite;
  }

  @keyframes pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.6; }
  }

  .input-row {
    display: flex;
    gap: 0.5rem;
  }

  .chat-input {
    flex: 1;
    padding: 0.75rem;
    background: rgba(212, 165, 116, 0.1);
    border: 1px solid #6b4d3d;
    border-radius: 0.5rem;
    color: #f5f1e8;
    font-family: inherit;
    font-size: 0.95rem;
    resize: none;
    height: 56px;
    display: flex;
    align-items: center;
  }

  .chat-input:focus {
    outline: none;
    border-color: #d4a574;
  }

  .chat-input:disabled {
    opacity: 0.6;
  }

  .voice-btn {
    width: 56px;
    height: 56px;
    border-radius: 50%;
    padding: 0;
    background: #d4a574;
    border: none;
    cursor: pointer;
    transition: all 0.2s;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .voice-btn.listening {
    background: #e74c3c;
    box-shadow: 0 0 15px rgba(231, 76, 60, 0.8);
    animation: pulse-listen 0.5s infinite;
  }

  @keyframes pulse-listen {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.1); }
  }

  .mic-icon {
    width: 28px;
    height: 28px;
    color: #2a2015;
  }

  .voice-btn.listening .mic-icon {
    color: white;
  }

  .voice-btn:hover:not(:disabled) {
    background: #e8c8a0;
  }

  .voice-btn.listening:hover:not(:disabled) {
    background: #c0392b;
  }

  .voice-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .send-btn {
    width: 100%;
    padding: 0.75rem;
    background: #d4a574;
    border: none;
    border-radius: 0.5rem;
    color: #2a2015;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.2s;
    margin-top: 0.5rem;
  }

  .send-btn:hover:not(:disabled) {
    background: #e8c8a0;
  }

  .send-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  @media (min-width: 768px) {
    .messages {
      max-height: 500px;
    }
  }
</style>
