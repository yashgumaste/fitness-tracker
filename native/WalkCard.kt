package com.yashgumaste.fitnesstracker

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * What the walk notification says: like Google Maps' navigation card, one colour for what you're doing now, that in
 * bold, what's next under it, a progress bar and buttons. With a walk plan the bar is the plan and "next" is its next
 * part; without one it's the next kilometre; in a race, the race's distance. Pure (no Android), so it can be checked
 * on its own; WalkService.note() draws it.
 */
object WalkCard {
    /** bold + rest: the title. progress: 0–1000. skip: the button that moves the plan on ("Skip to steady"), or null. */
    class Card(val look: String, val sub: String, val bold: String, val rest: String, val text: String, val progress: Int, val skip: String?)

    // the card's colour for each look: dark enough for white text
    val COLORS = mapOf("walk" to 0xFF0B6146.toInt(), "push" to 0xFF8A4A00.toInt(), "jog" to 0xFF9A3324.toInt(),
        "easy" to 0xFF1D4F82.toInt(), "paused" to 0xFF454A54.toInt())
    val ICONS = mapOf("walk" to "ic_card_walk", "push" to "ic_card_push", "jog" to "ic_card_jog", "easy" to "ic_card_walk", "paused" to "ic_card_pause")

    private fun n(v: Long, w: String) = "$v $w" + (if (v == 1L) "" else "s")
    /** "1 min 10 secs", "2 mins", "1 hr 5 mins" */
    fun dur(s: Long): String { val h = s / 3600; val m = s % 3600 / 60; val x = s % 60
        return listOfNotNull(if (h > 0) n(h, "hr") else null, if (m > 0) n(m, "min") else null, if (x > 0 && h == 0L) n(x, "sec") else null).joinToString(" ").ifEmpty { "0 secs" } }
    /** time so far, in whole minutes once there is one */
    private fun soFar(s: Long) = dur(if (s >= 60) s - s % 60 else s)
    private fun km(m: Double) = String.format(Locale.US, "%.2f km", m / 1000)
    private fun steps(v: Long) = String.format(Locale.US, "%,d", v) + (if (v == 1L) " step" else " steps")

    /** "Push 6 of 6: quicker, longer steps" → "Push 6 of 6" */
    private fun name(b: WalkState.Block) = b.label.substringBefore(":").trim()
    /** in a sentence: "push 6 of 6" */
    private fun lower(b: WalkState.Block) = name(b).replaceFirstChar { it.lowercase() }
    /** on the button: "push", and just "walk" after a jog */
    private fun short(b: WalkState.Block, afterJog: Boolean): String { val s = lower(b).replace(Regex(" \\d+ of \\d+$"), ""); return if (afterJog && s == "fast walk") "walk" else s }
    private fun look(b: WalkState.Block) = when { b.jog -> "jog"; b.kind == "push" || b.kind == "race" -> "push"
        b.kind == "warm" || b.kind == "cool" || b.kind == "easy" || b.kind == "drink" -> "easy"; else -> "walk" }

    fun at(blocks: List<WalkState.Block>, sec: Long): Int { var i = 0; for (k in blocks.indices) if (blocks[k].from <= sec) i = k; return i }

    /** sec: where you are in the plan (moving seconds, moved on in a race); movingS: real moving seconds. */
    fun make(kind: String, paused: Boolean, blocks: List<WalkState.Block>?, sec: Long, movingS: Long, m: Double, steps: Long, gainM: Double,
             hasGps: Boolean, race: Boolean, goalM: Double, now: Long): Card {
        val hike = kind == "hike"; val word = if (hike) "Hike" else "Walk"
        val bl = if (hike || blocks.isNullOrEmpty()) null else blocks
        val inRace = race && goalM > 0 && bl != null
        val end = if (inRace) 0L else bl?.firstOrNull { it.kind == "done" }?.from ?: 0L
        val progress = when {
            inRace -> m / goalM * 1000
            end > 0 -> sec * 1000.0 / end
            else -> m % 1000
        }.toInt().coerceIn(0, 1000)
        val time = soFar(movingS); val up = if (hike && gainM >= 1) " · ↑ ${gainM.toInt()} m" else ""
        if (paused) return Card("paused", "$time · ${km(m)}$up", "$word paused", "", if (steps > 0) "${steps(steps)} so far" else "", progress, null)
        if (bl == null) {
            val left = Math.max(10, Math.round((1000 - m % 1000) / 10).toInt() * 10); val nextKm = (m / 1000).toInt() + 1
            val text = if (!hasGps && m <= 0) "Finding GPS…" else "Next: $nextKm km, in " + (if (left >= 1000) "1 km" else "$left m")
            return Card("walk", time + (if (steps > 0) " · ${steps(steps)}" else "") + up, km(m), if (hike) " hiked" else " walked", text, progress, null)
        }
        val i = at(bl, sec); val b = bl[i]; val nx = bl.getOrNull(i + 1); val left = if (nx != null) nx.from - sec else 0L
        if (inRace) {
            val togo = goalM - m
            if (togo <= 0) return Card("walk", "$time · ${km(m)}", "Full distance done", "", "Well done! Tap Finish to save it", 1000, null)
            val far = String.format(Locale.US, "%.1f km to go", Math.max(0.1, togo / 1000))
            return Card(look(b), "$time · ${km(m)}", name(b), if (left > 0) " · ${dur(left)} left" else "", (if (nx != null) "Next: ${lower(nx)} · " else "") + far, progress, null)
        }
        if (b.kind == "done") return Card("walk", "$time · ${km(m)}", b.label, "", if (steps > 0) steps(steps) else "", 1000, null)
        val sub = "$time · ${km(m)}" + (if (end > sec) " · ends " + SimpleDateFormat("h:mm a", Locale.ENGLISH).format(Date(now + (end - sec) * 1000)) else "")
        // an easy walk's label is advice ("Rest it: only walk if it doesn't hurt"): said whole
        if (b.kind == "easy") return Card("easy", sub, b.label, "", if (left > 0) "${dur(left)} left" else "", progress, null)
        val after = bl.getOrNull(i + 2)
        val text = when { nx == null -> ""; nx.kind == "done" -> "Next: plan done, you can stop"
            else -> "Next: ${lower(nx)}" + (if (after != null && after.from > nx.from) " for ${dur(after.from - nx.from)}" else "") }
        val skip = if (nx == null || nx.kind == "done") null else "Skip to ${short(nx, b.jog)}"
        return Card(look(b), sub, name(b), if (left > 0) " · ${dur(left)} left" else "", text, progress, skip)
    }

    /** The plan with its next part starting now (the rest moves up, so the walk ends sooner), and what that part is; null: nothing to skip to. */
    fun skip(bl: List<WalkState.Block>, sec: Long): Pair<List<WalkState.Block>, String>? {
        if (bl.isEmpty()) return null
        val i = at(bl, sec); val nx = bl.getOrNull(i + 1) ?: return null; if (nx.kind == "done" || bl[i].kind == "easy") return null
        val d = nx.from - sec; if (d <= 0) return null
        return Pair(bl.mapIndexed { k, b -> if (k <= i) b else WalkState.Block(b.from - d, b.kind, b.label, b.cadMin, b.kmhMin, b.strideMin, b.cadMax, b.jog, b.say, b.word) }, short(nx, bl[i].jog))
    }
}
