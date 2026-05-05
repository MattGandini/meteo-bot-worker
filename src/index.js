async function sendTelegramMessage(env, chatId, text) {
	if (!env.TELEGRAM_BOT_TOKEN) {
		throw new Error("TELEGRAM_BOT_TOKEN non configurato");
	}

	const response = await fetch(
		`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
		{
			method: "POST",
			headers: {
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				chat_id: chatId,
				text,
			}),
		},
	);

	if (!response.ok) {
		throw new Error(`Errore Telegram sendMessage: ${response.status}`);
	}
}

async function getDailyWeather(env) {
	const latitude = env.LATITUDE;
	const longitude = env.LONGITUDE;
	const timezone = env.TIMEZONE || "Europe/Rome";
	const city = env.CITY_NAME || "Località configurata";

	if (!latitude || !longitude) {
		throw new Error("LATITUDE e LONGITUDE non configurate");
	}

	const url = new URL("https://api.open-meteo.com/v1/forecast");
	url.searchParams.set("latitude", latitude);
	url.searchParams.set("longitude", longitude);
	url.searchParams.set(
		"daily",
		"weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max",
	);
	url.searchParams.set("timezone", timezone);
	url.searchParams.set("forecast_days", "1");

	const response = await fetch(url.toString());

	if (!response.ok) {
		throw new Error(`Errore Open-Meteo forecast: ${response.status}`);
	}

	const data = await response.json();
	const daily = data.daily;

	if (!daily?.time?.length) {
		throw new Error("Dati meteo non disponibili");
	}

	return {
		city,
		date: daily.time[0],
		weatherCode: daily.weather_code?.[0],
		tempMax: daily.temperature_2m_max?.[0],
		tempMin: daily.temperature_2m_min?.[0],
		precipitationProbability: daily.precipitation_probability_max?.[0],
		windSpeedMax: daily.wind_speed_10m_max?.[0],
	};
}

function weatherCodeToText(code) {
	switch (code) {
		case 0:
			return "Cielo sereno";
		case 1:
			return "Prevalentemente sereno";
		case 2:
			return "Parzialmente nuvoloso";
		case 3:
			return "Coperto";
		case 45:
			return "Nebbia";
		case 48:
			return "Nebbia con brina";
		case 51:
		case 53:
		case 55:
			return "Pioviggine";
		case 61:
		case 63:
		case 65:
			return "Pioggia";
		case 71:
		case 73:
		case 75:
			return "Neve";
		case 80:
		case 81:
		case 82:
			return "Rovesci di pioggia";
		case 95:
			return "Temporale";
		case 96:
		case 99:
			return "Temporale con grandine";
		default:
			return "Meteo non disponibile";
	}
}

function getPracticalAdvice(weather) {
	if ([95, 96, 99].includes(weather.weatherCode)) {
		return "Possibili temporali: muoviti con prudenza e controlla gli aggiornamenti prima di uscire.";
	}

	if (weather.precipitationProbability >= 60) {
		return "Probabilità di pioggia alta: porta un ombrello o una giacca impermeabile.";
	}

	if (weather.tempMax >= 28) {
		return "Giornata calda: scegli vestiti leggeri e ricordati di idratarti.";
	}

	if (weather.tempMin <= 8) {
		return "Mattina fredda: meglio una giacca pesante, soprattutto nelle prime ore.";
	}

	if (weather.windSpeedMax >= 30) {
		return "Vento sostenuto: considera una giacca antivento e fai attenzione negli spostamenti.";
	}

	return "Giornata tranquilla: vestiti a strati, al mattino può essere fresco.";
}

function formatDailyWeatherMessage(weather) {
	return `Buongiorno Mattia ☀️

Meteo di oggi - ${weather.city}
Data: ${weather.date}

Condizione: ${weatherCodeToText(weather.weatherCode)}
Temperatura: ${weather.tempMin}°C / ${weather.tempMax}°C
Probabilità pioggia: ${weather.precipitationProbability}%
Vento max: ${weather.windSpeedMax} km/h

Consiglio pratico:
${getPracticalAdvice(weather)}`;
}

export default {
	async scheduled(event, env, ctx) {
		try {
			console.log("Invio meteo automatico programmato...");

			if (!env.TELEGRAM_CHAT_ID) {
				throw new Error("TELEGRAM_CHAT_ID non configurato");
			}

			const weather = await getDailyWeather(env);
			const message = formatDailyWeatherMessage(weather);

			await sendTelegramMessage(env, env.TELEGRAM_CHAT_ID, message);

			console.log("Meteo automatico inviato correttamente.");
		} catch (error) {
			console.error("Errore invio meteo automatico:", error);
		}
	},

	async fetch(request, env, ctx) {
		if (request.method === "GET") {
			return new Response("Meteo Bot Worker online");
		}

		if (request.method === "POST") {
			let update;

			try {
				update = await request.json();
			} catch {
				return new Response("JSON non valido", { status: 400 });
			}

			const message = update.message;

			if (!message) {
				return new Response("Update ignorato");
			}

			const text = message.text;
			const chatId = message.chat?.id;

			console.log({ text, chatId });

			try {
				if (text === "/start") {
					await sendTelegramMessage(
						env,
						chatId,
						"Ciao! Sono il Meteo Bot. Scrivi /meteo per ricevere le previsioni aggiornate.",
					);

					return new Response("Messaggio start inviato");
				}

				if (text === "/meteo") {
					await sendTelegramMessage(
						env,
						chatId,
						"Sto recuperando il meteo aggiornato...",
					);

					const weather = await getDailyWeather(env);
					const weatherMessage = formatDailyWeatherMessage(weather);

					await sendTelegramMessage(env, chatId, weatherMessage);

					return new Response("Meteo inviato");
				}

				await sendTelegramMessage(
					env,
					chatId,
					"Comando non riconosciuto. Scrivi /meteo per ricevere il meteo.",
				);

				return new Response("Messaggio comando non riconosciuto inviato");
			} catch (error) {
				return new Response(error.message, { status: 500 });
			}
		}

		return new Response("Metodo non consentito", { status: 405 });
	},
};
