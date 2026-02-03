import axios from 'axios';

const MEALDB_BASE_URL = process.env.MEALDB_BASE_URL || 'https://www.themealdb.com/api/json/v1/1';

// Cache system to prevent hitting themealdb too frequently
const cache = new Map();
const REQUEST_DELAY = 1000; // milliseconds between requests (1 second to be safe)
const CACHE_TTL = 3600000; // 1 hour in milliseconds
let lastRequestTime = 0;

/**
 * Rate-limited request with exponential backoff
 */
async function rateLimitedRequest(url, params) {
  const now = Date.now();
  const timeSinceLastRequest = now - lastRequestTime;
  
  if (timeSinceLastRequest < REQUEST_DELAY) {
    await new Promise(resolve => setTimeout(resolve, REQUEST_DELAY - timeSinceLastRequest));
  }
  
  lastRequestTime = Date.now();
  
  // Simple request without aggressive retries - let caching handle repeated calls
  try {
    const response = await axios.get(url, { params, timeout: 15000 });
    return response;
  } catch (error) {
    // If we hit rate limiting, wait and don't retry aggressively
    if (error.response?.status === 429) {
      console.warn('Rate limited by themealdb, waiting before retry...');
      await new Promise(resolve => setTimeout(resolve, 5000));
    }
    throw error;
  }
}

/**
 * Get cached value or execute function
 */
async function getCachedOrFetch(cacheKey, fetchFn) {
  const cached = cache.get(cacheKey);
  if (cached) {
    const { data, timestamp } = cached;
    if (Date.now() - timestamp < CACHE_TTL) {
      console.log(`[CACHE HIT] ${cacheKey}`);
      return data;
    }
    cache.delete(cacheKey);
  }
  
  const data = await fetchFn();
  cache.set(cacheKey, { data, timestamp: Date.now() });
  return data;
}

/**
 * Parse amount string handling whole numbers, decimals, and fractions
 * "1/2" -> 0.5, "1 1/2" -> 1.5, "2" -> 2, "2.5" -> 2.5
 */
function parseAmount(measure) {
  if (!measure) return { numeric: 0, unit: '', original: measure };
  
  const numMatch = measure.match(/^([\d\s.\/]+)(.*)/);
  if (!numMatch) return { numeric: 0, unit: '', original: measure };
  
  const numPart = numMatch[1].trim();
  const unit = numMatch[2].trim();
  let total = 0;

  // Split by spaces and process each part (handles "1 1/2")
  const parts = numPart.split(/\s+/);
  for (const part of parts) {
    if (part.includes('/')) {
      const [num, den] = part.split('/');
      total += parseFloat(num) / parseFloat(den);
    } else {
      total += parseFloat(part) || 0;
    }
  }

  return { numeric: total, unit, original: measure };
}

/**
 * Normalize a TheMealDB meal to our consistent Recipe format
 */
function normalizeMeal(meal) {
  if (!meal) return null;

  // Extract ingredients and measures
  const ingredients = [];
  for (let i = 1; i <= 20; i++) {
    const ingredient = meal[`strIngredient${i}`];
    const measure = meal[`strMeasure${i}`];
    if (ingredient && ingredient.trim()) {
      ingredients.push({
        name: ingredient.trim(),
        measure: measure ? measure.trim() : ''
      });
    }
  }

  // Merge duplicate ingredients by name, adding amounts
  const merged = new Map();
  for (const ing of ingredients) {
    const key = ing.name.toLowerCase();
    if (merged.has(key)) {
      // Combine with existing
      const existing = merged.get(key);
      const parsed1 = parseAmount(existing.measure);
      const parsed2 = parseAmount(ing.measure);
      
      if (parsed1.numeric > 0 && parsed2.numeric > 0) {
        // Both have numeric amounts - add them
        const combined = parsed1.numeric + parsed2.numeric;
        const unit = parsed1.unit || parsed2.unit;
        existing.measure = combined + (unit ? ' ' + unit : '');
      } else if (parsed2.numeric > 0) {
        existing.measure = ing.measure;
      }
      // Otherwise keep original
    } else {
      merged.set(key, { ...ing });
    }
  }
  
  const finalIngredients = Array.from(merged.values());

  // Split instructions into steps by newline or period
  let steps = [];
  if (meal.strInstructions) {
    const instructions = meal.strInstructions;
    // Split by periods or newlines, then filter empty
    steps = instructions
      .split(/\.\s+|\n\n/)
      .map(s => s.trim())
      .filter(s => s.length > 0)
      .map(s => s.endsWith('.') ? s : s + '.');
  }

  // Derive timeMinutes heuristic
  let timeMinutes = 30; // default
  if (steps.length > 0) {
    timeMinutes = Math.max(15, Math.min(60, steps.length * 5 + 10));
  }

  // Derive difficulty heuristic
  let difficulty = 'easy';
  const ingredientCount = finalIngredients.length;
  const stepCount = steps.length;
  if (ingredientCount > 12 || stepCount > 8) {
    difficulty = 'hard';
  } else if (ingredientCount > 8 || stepCount > 5) {
    difficulty = 'medium';
  }

  return {
    id: meal.idMeal,
    name: meal.strMeal || '',
    image: meal.strMealThumb || '',
    category: meal.strCategory || '',
    area: meal.strArea || '',
    instructions: meal.strInstructions || '',
    steps,
    ingredients: finalIngredients,
    timeMinutes,
    difficulty,
    shortInfo: '' // will be filled by AI or left empty
  };
}

/**
 * Fetch a random meal from TheMealDB
 */
export async function getRandomRecipe() {
  try {
    const response = await rateLimitedRequest(`${MEALDB_BASE_URL}/random.php`);
    const meal = response.data.meals?.[0];
    return normalizeMeal(meal);
  } catch (error) {
    console.error('Error fetching random recipe:', error.message);
    return null;
  }
}

/**
 * Search recipes by name
 */
export async function searchRecipesByName(query) {
  try {
    const cacheKey = `search:${query.toLowerCase()}`;
    return await getCachedOrFetch(cacheKey, async () => {
      const response = await rateLimitedRequest(`${MEALDB_BASE_URL}/search.php`, { s: query });
      const meals = response.data.meals || [];
      return meals.map(normalizeMeal).filter(Boolean);
    });
  } catch (error) {
    console.error('Error searching recipes:', error.message);
    return [];
  }
}

/**
 * Get a recipe by ID
 */
export async function getRecipeById(id) {
  try {
    const cacheKey = `recipe:${id}`;
    return await getCachedOrFetch(cacheKey, async () => {
      console.log(`[DEBUG] getRecipeById called with ID: ${id}, type: ${typeof id}`);
      
      const response = await rateLimitedRequest(`${MEALDB_BASE_URL}/lookup.php`, { i: id });
      
      console.log(`[DEBUG] API Response for ID ${id}: status=${response.status}, meals=${response.data.meals?.length || 0}`);
      
      if (!response.data.meals || response.data.meals.length === 0) {
        console.log(`[DEBUG] No meal found for ID: ${id}`);
        return null;
      }
      
      const meal = response.data.meals[0];
      console.log(`[DEBUG] Found meal: ${meal.strMeal} (ID: ${meal.idMeal})`);
      
      return normalizeMeal(meal);
    });
  } catch (error) {
    console.error(`[DEBUG] Error fetching recipe by ID ${id}:`, error.message);
    return null;
  }
}

/**
 * Get recipes by category
 */
export async function getRecipesByCategory(category) {
  try {
    const cacheKey = `category:${category.toLowerCase()}`;
    return await getCachedOrFetch(cacheKey, async () => {
      const response = await rateLimitedRequest(`${MEALDB_BASE_URL}/filter.php`, { c: category });
      const meals = response.data.meals || [];
      // These are partial meals (only id, name, image), so fetch full details with rate limiting
      const fullRecipes = [];
      for (const meal of meals.slice(0, 5)) {
        const recipe = await getRecipeById(meal.idMeal);
        if (recipe) fullRecipes.push(recipe);
      }
      return fullRecipes;
    });
  } catch (error) {
    console.error('Error fetching recipes by category:', error.message);
    return [];
  }
}
