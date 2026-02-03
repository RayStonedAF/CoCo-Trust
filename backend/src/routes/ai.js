import express from 'express';
import * as ollama from '../services/ollama.js';
import * as deepgram from '../services/deepgram.js';

const router = express.Router();

/**
 * POST /api/ai/recipe-summary
 * Generate a short summary of a recipe using AI
 */
router.post('/recipe-summary', async (req, res) => {
  try {
    const { recipeName, category, area, ingredients, steps } = req.body;
    
    if (!recipeName || !ingredients || !steps) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const summary = await ollama.generateRecipeSummary(
      recipeName,
      category || 'Unknown',
      area || 'Unknown',
      ingredients,
      steps
    );

    res.json({ text: summary });
  } catch (error) {
    console.error('Error in /recipe-summary:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/ai/chat
 * Chat endpoint for multi-turn conversation
 */
router.post('/chat', async (req, res) => {
  try {
    const { messages, userName } = req.body;

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: 'Messages array required' });
    }

    const reply = await ollama.chatWithCoco(messages, userName || 'friend');

    res.json({ reply });
  } catch (error) {
    console.error('Error in /chat:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/ai/transcribe
 * Convert speech to text using Deepgram STT
 */
router.post('/transcribe', async (req, res) => {
  try {
    // req.body is the audio buffer
    const audioBuffer = req.body;

    if (!audioBuffer || audioBuffer.length === 0) {
      return res.status(400).json({ error: 'Audio data required' });
    }

    console.log('[STT] Transcribing audio, size:', audioBuffer.length);
    const transcript = await deepgram.transcribeAudio(audioBuffer);

    if (!transcript) {
      return res.status(500).json({ error: 'Failed to transcribe audio' });
    }

    console.log('[STT] Success: transcribed to:', transcript);
    res.json({ text: transcript });
  } catch (error) {
    console.error('[STT] Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/ai/tts
 * Convert text to speech using Deepgram
 */
router.post('/tts', async (req, res) => {
  try {
    const { text } = req.body;

    if (!text || typeof text !== 'string') {
      return res.status(400).json({ error: 'Text required' });
    }

    console.log('[TTS] Generating speech for:', text.substring(0, 50) + '...');
    const audioBuffer = await deepgram.synthesizeSpeech(text);

    if (!audioBuffer) {
      console.error('[TTS] No audio buffer returned');
      return res.status(500).json({ error: 'Failed to synthesize speech' });
    }

    console.log('[TTS] Success: generated', audioBuffer.length, 'bytes');
    
    // Send as audio/wav
    res.set('Content-Type', 'audio/wav');
    res.set('Content-Length', audioBuffer.length);
    res.send(audioBuffer);
  } catch (error) {
    console.error('[TTS] Error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

export default router;
