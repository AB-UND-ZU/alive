# Chat

Chat accepts messages and commands in Test Mode. Messages stay in your game; they are not sent to other players.

```widget
popup chat
```

[[key:C]] Open chat.

[[key:/]] Enter a chat command.

[[key:Enter]] Send the chat message.

[[key:Tab]] Complete the command.

[[key:↑]] [[key:↓]] Browse command history.

[[key:Backspace]] Erase the last character.

[[key:Escape]] Clear the input, or close chat when empty.


## Command Reference

Arguments use spaces and case-sensitive names. `<arg>` is required; `[arg]` is optional. Invalid arguments return an error or usage above the hero.

```widget
command-reference
```

Use [Kits](kits.md) to give your hero a whole set of supplies.

## Try Commands

Type `/gi`. Tab accepts the gray suggestion; on touch screens, swipe right over the dialog or keyboard. Type a longer prefix to narrow the suggested word. Up and Down choose a suggestion. For `/give`, gear defaults to one. Stat suggestions use your class and level. From an empty line, Up recalls messages saved in this browser.

```scene
chat
```
