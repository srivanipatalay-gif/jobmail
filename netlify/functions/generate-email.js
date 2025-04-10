const { connectToDatabase } = require('./utils/database');
const fetch = require('node-fetch'); // Need to install node-fetch: npm install node-fetch@2

// --- Actual Gemini API call function ---
async function callGeminiAPI(jobText, resumeText, apiKey, model = "gemini-1.5-flash-latest", temperature = 0.6, retries = 1) {
    const apiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const preferredRoles = [ // Keep preferred roles accessible if needed by prompt
        "NodeJs Developer", "Full Stack Web", "Backend Developer", "Frontend Developer",
        "Software Engineer", "Web Developer", "Backend Engineer", "Frontend Engineer",
        "Full Stack Engineer", "Gen AI Engineer", "AI Engineer"
    ];

    // Construct the prompt similar to the one in the original background.js
    // NOTE: Ensure the prompt is concise and focuses on what the SERVER needs to do.
    // The extraction logic might move to a separate function/endpoint later if needed,
    // for now, let's keep it simpler and focus on generation.
    // Assuming the EXTENSION will eventually send pre-extracted data or we simplify the server task first.
    // Let's use the GENERATION prompt from background.js for this endpoint.
    const prompt = `
You are a professional career coach specializing in crafting compelling job application emails or professional replies based on context. Return ONLY the email body, with no additional text, preamble, or explanations.

**Context:**
- **Company:** [Company Name - This might need to be extracted first or passed from client]
- **Position/Topic:** [Role - This might need to be extracted first or passed from client]
- **Recipient Email (if known):** [Email - This might need to be extracted first or passed from client]
- **Summary of Job Posting/Message:** ${jobText}

**Candidate's Resume Snippets (Use for relevant skills/experience):**
${resumeText}

**Task:** Generate a professional email body based on the context.

**Guidelines:**
1.  **Opening:** Start appropriately. Avoid "I hope this email finds you well."
2.  **Purpose:** Clearly state the reason for writing.
3.  **Connection:** Briefly connect background to opportunity using resume snippets.
4.  **Enthusiasm (if applicable):** Express genuine interest.
5.  **Call to Action/Closing:** Suggest next steps. Professional closing.
6.  **Signature:** End with candidate's name and phone (extract from resume text if possible).
7.  **Resume Mention (if applying):** State resume is attached/available.
8.  **Length:** Concise, 150-250 words.
9.  **Tone:** Professional, clear, tailored.
10. **CRITICAL:** Output ONLY the email body. No "Subject:", no "Dear...", no notes, no preamble.

**Candidate Resume Details (for Name/Phone extraction):**
${resumeText}
`;

    const body = {
        contents: [{
            role: "user",
            parts: [{ text: prompt }]
        }],
        generationConfig: {
            temperature: temperature,
            // maxOutputTokens: 8192, // Optional
        },
         safetySettings: [ // Add safety settings
             { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
             { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
             { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
             { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
        ],
    };

    console.log(`Calling Gemini API. Endpoint: ${apiEndpoint.split('?')[0]}, Model: ${model}, Temp: ${temperature}, Retry Attempt: ${retries}`);

    try {
        const response = await fetch(apiEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });

        if (!response.ok) {
            // Handle non-2xx responses
            let errorBody;
            try {
                errorBody = await response.json();
            } catch (e) {
                errorBody = { error: { message: `API Error (${response.status}): ${response.statusText}` } };
            }
            const errorMessage = errorBody.error?.message || `API Error (${response.status}): ${response.statusText}`;
            console.error(`Gemini API Error (${response.status}):`, errorMessage, errorBody);

            // Simple Retry Logic for common transient errors (e.g., 500, 503)
            if ((response.status === 500 || response.status === 503 || response.status === 429) && retries > 0) {
                console.warn(`Retrying Gemini API call after ${response.status} error. Retries left: ${retries - 1}`);
                await new Promise(resolve => setTimeout(resolve, 1000)); // Wait 1 second
                return callGeminiAPI(jobText, resumeText, apiKey, model, temperature, retries - 1);
            }

            // Throw error for non-retried cases (e.g., 400 Bad Request, 401 Unauthorized)
            throw new Error(errorMessage);
        }

        const data = await response.json();

        // Check for safety blocks or empty response
        if (!data.candidates || data.candidates.length === 0) {
            let blockReason = "Unknown reason";
            if (data.promptFeedback && data.promptFeedback.blockReason) {
                 blockReason = `Safety Filter: ${data.promptFeedback.blockReason}`;
            } else if (data.candidates && data.candidates[0] && data.candidates[0].finishReason === 'SAFETY') {
                blockReason = 'Safety Filter: SAFETY';
            }
             console.warn(`Gemini content possibly blocked or empty response. Reason: ${blockReason}`, data);
             // Return a specific structure indicating blockage
             return { success: false, blocked: true, reason: blockReason, content: null };
        }

        // Extract content safely
        const contentPart = data.candidates[0]?.content?.parts?.[0]?.text;
        if (!contentPart) {
            console.error("Gemini API Error: Unexpected response structure - missing content part.", data);
            throw new Error("API Error: Unexpected response structure from Gemini.");
        }

        // Basic cleaning (remove potential markdown/preamble)
        let emailContent = contentPart.trim()
            .replace(/^```(text|email)?\s*/i, '')
            .replace(/\s*```$/, '')
            .replace(/^here'?s the email body:/i, '')
            .replace(/^subject:.*?\n/i, '') // Remove subject line if present
            .replace(/^dear hiring manager,?\s*/i, '')
            .trim();

        console.log("Gemini API call successful.");
        return { success: true, blocked: false, content: emailContent };

    } catch (error) {
        console.error("Error during fetch or processing Gemini response:", error);
        // If retries are exhausted or it's a non-network error caught here
         if (error instanceof Error && (error.message.includes('fetch') || error.message.includes('network') || error.name === 'FetchError') && retries > 0) {
             console.warn(`Retrying Gemini API call after fetch error. Retries left: ${retries - 1}`);
             await new Promise(resolve => setTimeout(resolve, 1000)); // Wait 1 second
             return callGeminiAPI(jobText, resumeText, apiKey, model, temperature, retries - 1);
         }
         // Re-throw the error if not retrying or if it's not a network-related fetch error
        throw error;
    }
}
// --- End Actual API call function ---

exports.handler = async (event, context) => {
     const geminiApiKey = process.env.GEMINI_API_KEY;
     if (!geminiApiKey || geminiApiKey === 'LOCAL_TEST_KEY_PLACEHOLDER') { // Also check for placeholder
         console.error("FATAL ERROR: GEMINI_API_KEY environment variable is not set or is a placeholder.");
         return { statusCode: 500, body: JSON.stringify({ error: 'Server configuration error: Missing or invalid API key' }) };
     }

    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: JSON.stringify({ error: 'Method Not Allowed' }) };
    }

    let payload;
    try {
        payload = JSON.parse(event.body);
    } catch (error) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Invalid JSON body' }) };
    }

    // TODO: Consider adding extraction logic here or in a separate step/endpoint
    // For now, we pass jobText and resumeText directly to the generation prompt.
    // We might need `companyName`, `role`, `email` from the client later.
    const { userId, jobText, resumeText } = payload;

    if (!userId || !jobText || !resumeText) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Missing required fields: userId, jobText, resumeText' }) };
    }

    let needsUpdate = false;
    let lastReset = null;

    try {
        const db = await connectToDatabase();
        const usersCollection = db.collection('users');

        // --- 1. Fetch User and Check Usage ---
        const user = await usersCollection.findOne({ userId: userId });

        if (!user) {
            return { statusCode: 404, body: JSON.stringify({ error: 'User not found' }) };
        }

        const currentDate = new Date();
        const currentDateStr = currentDate.toISOString().split('T')[0];
        let usageCount = user.emailCount || 0;
        lastReset = user.lastReset || '1970-01-01';

        if (lastReset !== currentDateStr) {
            console.log(`Usage reset for user ${userId}. Old date: ${lastReset}, New date: ${currentDateStr}`);
            usageCount = 0;
            lastReset = currentDateStr;
            needsUpdate = true;
        }

        const isPremium = user.isPremium && user.premiumExpiration && new Date(user.premiumExpiration) > currentDate;
        const limit = isPremium ? 40 : 10;

        if (usageCount >= limit) {
            console.log(`Usage limit reached for user ${userId}. Count: ${usageCount}, Limit: ${limit}, Premium: ${isPremium}`);
            return {
                statusCode: 429,
                body: JSON.stringify({
                    error: 'Daily email limit reached.',
                    usage: { count: usageCount, limit: limit, isPremium: isPremium, canSend: false }
                }),
                 headers: { 'Content-Type': 'application/json' }
            };
        }

        // --- 2. Call ACTUAL Gemini API ---
        console.log(`Attempting email generation for user ${userId}. Current count: ${usageCount}`);
        const geminiResult = await callGeminiAPI(jobText, resumeText, geminiApiKey); // Use the real function

        // Handle blocked content or other non-successful API calls that didn't throw
        if (!geminiResult.success) {
            if (geminiResult.blocked) {
                console.warn(`Content blocked for user ${userId}. Reason: ${geminiResult.reason}`);
                // Send a specific error back to the client for blocked content
                return { statusCode: 400, body: JSON.stringify({ error: `Content generation blocked: ${geminiResult.reason}` }) };
            } else {
                // Should not happen if callGeminiAPI throws errors correctly, but handle just in case
                console.error(`Gemini API call failed without throwing for user ${userId}.`);
                throw new Error("Gemini API call failed unexpectedly.");
            }
        }

        // --- 3. Update Usage Count in DB (Only on Success) ---
        const newUsageCount = usageCount + 1;
        const updateData = {
            $set: {
                emailCount: newUsageCount,
                lastReset: lastReset
            }
        };
        await usersCollection.updateOne({ userId: userId }, updateData);
        needsUpdate = false; // Reset flag
        console.log(`Usage count updated for user ${userId} to ${newUsageCount}`);

        // --- 4. Return Success Response ---
         const finalUsage = {
            count: newUsageCount,
            limit: limit,
            isPremium: isPremium,
            canSend: newUsageCount < limit
        };

        return {
            statusCode: 200,
            body: JSON.stringify({
                emailContent: geminiResult.content,
                usage: finalUsage
            }),
             headers: { 'Content-Type': 'application/json' }
        };

    } catch (error) {
        console.error(`Error in /generate-email for user ${userId}:`, error);
         if (needsUpdate && userId && lastReset) {
            try {
                const db = await connectToDatabase();
                await db.collection('users').updateOne({ userId: userId }, { $set: { emailCount: 0, lastReset: lastReset } });
                console.log(`Reset usage count/date for user ${userId} after error.`);
            } catch (updateError) {
                console.error(`Failed to update usage count/date for user ${userId} after error:`, updateError);
            }
         }
        // Return specific error message if it's available from Gemini error, otherwise generic
        const errorMessage = error.message.startsWith('API Error') || error.message.includes('Gemini') ? error.message : 'Internal Server Error';
        return {
            statusCode: 500,
            body: JSON.stringify({ error: errorMessage }), // Send more specific error if possible
             headers: { 'Content-Type': 'application/json' }
        };
    }
};