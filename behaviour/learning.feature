Feature: Learning

  @UC-LEARNING-1
  Scenario: I see the options before answering
    Given a question has no attempts
    When I request the quiz
    Then all options arrive without a key or explanation

  @UC-LEARNING-2
  Scenario: I learn why my answer was wrong
    Given I have a new question
    When I choose an incorrect option
    Then the verdict identifies my choice, the key and the explanation

  @UC-LEARNING-3
  Scenario: I answer safely across tabs
    Given another tab changed the order
    When I press an old option
    Then nothing is recorded until I choose again from the refreshed options

  @UC-LEARNING-4
  Scenario: I retake a whole branch
    Given Root shows a nested question
    When I answer from Root
    Then the answer belongs to its space and retaking the branch clears it

  @UC-LEARNING-5
  Scenario: I compare scores across spaces
    Given two branches contain questions
    When I answer a nested question correctly
    Then the score rolls up through its ancestors

  @UC-LEARNING-6
  Scenario: I follow the current chapter and selected parts
    Given the methods chapter is visible
    When I select its part
    Then the questions follow my picks as I change them

  @UC-LEARNING-7
  Scenario: I narrow to a passage
    Given a methods highlight limits the quiz to one question
    When I select the results part
    Then the results question replaces the passage question

  @UC-LEARNING-8
  Scenario: I review options in a small pane
    Given an answered card hides an unused option
    When I expand the passed over option
    Then all three options are visible

  @UC-LEARNING-9
  Scenario: I find words on a card
    Given the question and an option mention manifest
    When I search for manifest
    Then both matches are marked and navigation wraps

  @UC-LEARNING-10
  Scenario: I edit questions in Markdown
    Given the editor has loaded the file
    When I type in two bursts
    Then both revisions save in the same sitting

  @UC-LEARNING-11
  Scenario: I see why a question is excluded
    Given a valid question is open
    When I remove its answer tick
    Then the editor preserves the draft and explains the missing tick

  @UC-LEARNING-12
  Scenario: I undo an edit to a nested quiz
    Given I read a nested quiz
    When I edit its Markdown
    Then its history lets me undo the edit in that space

  @UC-LEARNING-13
  Scenario: An agent adds a sourced question
    Given the agent adds a question with an absolute source path
    When the agent lists questions
    Then the question cites a project relative file

  @UC-LEARNING-14
  Scenario: An agent sharpens a question
    Given I already answered correctly
    When the agent rewords the question
    Then its identity and the result remain

  @UC-LEARNING-15
  Scenario: An agent drops a question
    Given a question has one answer
    When the agent removes it
    Then the result reports one lost answer

  @UC-LEARNING-16
  Scenario: An agent follows my progress
    Given the question state is unanswered
    When I make a wrong attempt
    Then the state reports the attempt and tracks the next correct one

  @UC-LEARNING-17
  Scenario: I accept a proposed question change
    Given an agent has proposed a revision without changing the file
    When I accept it
    Then the Markdown changes and the decision appears in history

  @UC-LEARNING-18
  Scenario: I explain a declined change
    Given a proposed rewrite is waiting
    When I decline with a reason
    Then the agent can read it and later stale revisions cannot be accepted

  @UC-LEARNING-19
  Scenario: I choose which proposed wording to keep
    Given a revision has two changes
    When I accept only the second
    Then the selected text lands and I can also supply my own wording

  @UC-LEARNING-20
  Scenario: An agent receives one review summary
    Given two proposals are waiting
    When I accept one and decline the other
    Then the agent receives one summary after the quiet period

  @UC-LEARNING-21
  Scenario: I resolve a conflicting edit
    Given a writer changed the quiz on disk
    When I choose Keep mine
    Then my draft saves against the newer revision

  @UC-LEARNING-22
  Scenario: An agent withdraws a proposed rewrite
    Given a pending question rewrite
    When the author withdraws the proposal
    Then the proposal is withdrawn and the quiz remains unchanged

  @UC-LEARNING-23
  Scenario: An agent must cite a real passage
    Given the quiz already has one question
    When the agent tries to cite missing words
    Then the original question stands alone

  @UC-LEARNING-24
  Scenario: I point to the source independently of my answer
    Given an unanswered card with a source
    When I press the passage then an option
    Then the option only submits an answer

  @UC-LEARNING-25
  Scenario: I see why no quiz opens
    Given the quiz page is waiting
    When the host names a project without a folder
    Then I see a project prompt and no questions are requested

  @UC-LEARNING-26
  Scenario: I retry after losing the server
    Given the server goes away with a quiz open
    When I change epics
    Then the page explains the outage and retry clears the cover

  @UC-LEARNING-27
  Scenario: I use the host to open the editor
    Given a quiz can report its controls
    When the host provides a header and footer
    Then the footer shows my score and Edit opens the file

  @UC-LEARNING-28
  Scenario: I keep old quizzes after conversion
    Given a project has the original questions file
    When I open the same quiz twice
    Then the questions appear only once and the original file is preserved
