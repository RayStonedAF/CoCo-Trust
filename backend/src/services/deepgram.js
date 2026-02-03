import axios from 'axios';

const DEEPGRAM_STT_URL = 'https://api.deepgram.com/v1/listen';
const DEEPGRAM_TTS_URL = 'https://api.deepgram.com/v1/speak';

/**
 * Convert speech to text using Deepgram STT
 * @param {Buffer} audioBuffer - Audio data buffer
 * @returns {Promise<string>} - Transcribed text
 */
export async function transcribeAudio(audioBuffer) {
  // Read API key at runtime, not at import time
  const DEEPGRAM_API_KEY = process.env.DEEPGRAM_API_KEY;
  
  console.log('[Deepgram STT] API Key configured:', !!DEEPGRAM_API_KEY);
  
  if (!DEEPGRAM_API_KEY) {
    throw new Error('No Deepgram API key configured');
  }

  try {
    console.log('[Deepgram STT] Transcribing audio, size:', audioBuffer.length, 'bytes');
    
    const response = await axios.post(DEEPGRAM_STT_URL, audioBuffer, {
      headers: {
        'Authorization': `Token ${DEEPGRAM_API_KEY}`,
        'Content-Type': 'audio/wav'
      },
      params: {
        model: 'nova-2',
        language: 'de',
        smart_format: true
      },
      timeout: 30000
    });

    console.log('[Deepgram STT] Response status:', response.status);
    console.log('[Deepgram STT] Full response:', JSON.stringify(response.data, null, 2));

    const transcript = response.data?.results?.channels?.[0]?.alternatives?.[0]?.transcript || '';
    console.log('[Deepgram STT] Transcript:', transcript);

    return transcript;
  } catch (error) {
    console.error('[Deepgram STT] Error:', error.message);
    console.error('[Deepgram STT] Error code:', error.code);
    console.error('[Deepgram STT] Response status:', error.response?.status);
    console.error('[Deepgram STT] Response data:', error.response?.data);
    throw new Error(`Deepgram STT error: ${error.response?.data?.error?.message || error.message}`);
  }
}


export async function synthesizeSpeech(text) {
  // Read API key at runtime, not at import time
  const DEEPGRAM_API_KEY = process.env.DEEPGRAM_API_KEY;
  
  console.log('[Deepgram TTS] API Key configured:', !!DEEPGRAM_API_KEY);
  
  if (!DEEPGRAM_API_KEY) {
    console.warn('[Deepgram TTS] No API key configured. Skipping TTS.');
    return null;
  }

  try {
    console.log('[Deepgram TTS] Synthesizing text:', text.substring(0, 50) + '...');
    
    const response = await axios.post(DEEPGRAM_TTS_URL, { text }, {
      headers: {
        'Authorization': `Token ${DEEPGRAM_API_KEY}`,
        'Content-Type': 'application/json'
      },
      params: {
        model: 'aura-asteria-en',
        encoding: 'linear16'
      },
      responseType: 'arraybuffer',
      timeout: 30000
    });

    console.log('[Deepgram TTS] Response status:', response.status);
    console.log('[Deepgram TTS] Audio size:', response.data.length, 'bytes');

    return Buffer.from(response.data);
  } catch (error) {
    console.error('[Deepgram TTS] Error:', error.message);
    console.error('[Deepgram TTS] Error code:', error.code);
    console.error('[Deepgram TTS] Response status:', error.response?.status);
    console.error('[Deepgram TTS] Response data:', error.response?.data);
    throw new Error(`Deepgram TTS error: ${error.response?.data?.error?.message || error.message}`);
  }
}
